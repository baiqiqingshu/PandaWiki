package usecase

import (
	"cmp"
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"math"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"

	"gorm.io/gorm"

	"github.com/chaitin/panda-wiki/consts"
	"github.com/chaitin/panda-wiki/domain"
)

var (
	ErrAgentDenied = errors.New("agent access denied")
	ErrAgentInput  = errors.New("invalid agent request")
	ErrAgentStale  = errors.New("agent hit no longer current")
)

// A grant selects one existing reader. Never use anonymous or admin fallback.
func (u *NodeUsecase) AgentRead(ctx context.Context, grant domain.AgentGrant, action string, req domain.AgentReadReq) (any, error) {
	if grant.AuthID == 0 || !slices.Contains(grant.Actions, action) {
		return nil, ErrAgentDenied
	}
	kb, err := u.kbRepo.GetKnowledgeBaseByID(ctx, grant.KBID)
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, ErrAgentDenied
	}
	if err != nil {
		return nil, err
	}
	if kb.AccessSettings.IsForbidden {
		return nil, ErrAgentDenied
	}
	if _, err := u.authRepo.GetAuthById(ctx, kb.ID, grant.AuthID); err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrAgentDenied
		}
		return nil, err
	}
	if action == "libraries" {
		return []struct {
			ID   string `json:"kb_id"`
			Name string `json:"name"`
		}{{kb.ID, kb.Name}}, nil
	}
	if req.Cursor < 0 || req.Before < 0 || req.After < 0 || req.Before > 10 || req.After > 10 {
		return nil, ErrAgentInput
	}
	index, err := u.agentIndex(ctx, grant)
	if err != nil {
		return nil, err
	}
	if req.ParentID != "" && index[req.ParentID].Type != domain.NodeTypeFolder {
		return nil, ErrAgentDenied
	}
	switch action {
	case "list":
		var nodes []domain.ShareNodeListItemResp
		for _, node := range index {
			if node.ParentID == req.ParentID {
				nodes = append(nodes, node)
			}
		}
		slices.SortFunc(nodes, func(a, b domain.ShareNodeListItemResp) int {
			return cmp.Or(cmp.Compare(a.Position, b.Position), cmp.Compare(a.ID, b.ID))
		})
		items := make([]domain.AgentNode, 0, len(nodes))
		for _, node := range nodes {
			items = append(items, domain.AgentNode{ID: node.ID, Name: node.Name, Type: node.Type})
		}
		return agentPage(items, req.Cursor), nil
	case "search":
		if normalizeManualText(req.Query) == "" || utf8.RuneCountInString(req.Query) > 256 {
			return nil, ErrAgentInput
		}
		results, err := SearchManual(ctx, u.nodeRepo, u.authRepo, kb.ID, grant.AuthID, req.Query, math.MaxInt)
		if err != nil {
			return nil, fmt.Errorf("search manual: %w", err)
		}
		items := make([]domain.AgentNode, 0)
		for _, result := range results {
			node, ok := index.source(result.NodeID, req.ParentID)
			if !ok {
				continue
			}
			for _, hit := range result.Hits {
				id := fmt.Sprintf("%s.%d.%d.%d.%s", hit.ReleaseID, hit.Block, hit.Start, hit.End, hit.Checksum)
				node.Hits = append(node.Hits, domain.AgentHit{
					ReleaseID: hit.ReleaseID, Hit: id, Link: agentLink(node.ID, id),
					Snippet: staticFileURLRegex.ReplaceAllString(hit.Snippet, "[附件]"),
				})
			}
			items = append(items, node)
		}
		return agentPage(items, req.Cursor), nil
	case "context", "image":
		source, ok := index.source(req.NodeID, "")
		if !ok {
			return nil, ErrAgentDenied
		}
		node, err := u.nodeRepo.GetNodeReleaseDetailByKBIDAndID(ctx, kb.ID, req.NodeID)
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, ErrAgentDenied
		}
		if err != nil {
			return nil, err
		}
		entry := index[req.NodeID]
		if node.Permissions.Visible != entry.Permissions.Visible || node.Permissions.Visitable != entry.Permissions.Visitable {
			return nil, ErrAgentDenied
		}
		if node.ParentID != entry.ParentID || node.Name != source.Name || node.Type != source.Type {
			return nil, ErrAgentStale
		}
		return u.agentContext(ctx, action, req, source, node)
	}
	return nil, ErrAgentDenied
}

type agentIndex map[string]domain.ShareNodeListItemResp

// Reuse share navigation visibility and apply the detail permission to every ancestor.
func (u *NodeUsecase) agentIndex(ctx context.Context, g domain.AgentGrant) (agentIndex, error) {
	navs, err := u.GetShareNodeList(ctx, g.KBID, g.AuthID)
	if err != nil {
		return nil, err
	}
	ids, err := u.GetNodeIdsByAuthId(ctx, g.AuthID, consts.NodePermNameVisitable)
	if err != nil {
		return nil, err
	}
	partial := make(map[string]bool, len(ids))
	for _, id := range ids {
		partial[id] = true
	}
	children := make(map[string][]domain.ShareNodeListItemResp)
	for _, nav := range navs {
		for _, n := range nav.List {
			perm := n.Permissions.Visitable
			if perm == consts.NodeAccessPermOpen || (perm == consts.NodeAccessPermPartial && partial[n.ID]) {
				children[n.ParentID] = append(children[n.ParentID], n)
			}
		}
	}
	index := make(agentIndex)
	queue := children[""]
	for len(queue) > 0 {
		n := queue[0]
		queue = queue[1:]
		if _, seen := index[n.ID]; seen || n.ID == "" {
			continue
		}
		index[n.ID] = n
		if n.Type == domain.NodeTypeFolder {
			queue = append(queue, children[n.ID]...)
		}
	}
	return index, nil
}

func (index agentIndex) source(id, parent string) (domain.AgentNode, bool) {
	n := index[id]
	if n.Type != domain.NodeTypeDocument {
		return domain.AgentNode{}, false
	}
	path := []string{n.Name}
	inside := parent == ""
	for p := n.ParentID; p != ""; p = index[p].ParentID {
		inside = inside || p == parent
		path = append(path, index[p].Name)
	}
	slices.Reverse(path)
	return domain.AgentNode{ID: id, Name: n.Name, Type: n.Type, Path: path}, inside
}

func agentPage(items []domain.AgentNode, cursor int) domain.AgentPageResp {
	start := min(cursor, len(items))
	end := min(start+20, len(items))
	page := domain.AgentPageResp{Nodes: items[start:end]}
	if end < len(items) {
		page.NextCursor = end
	}
	return page
}

func agentLink(id, hit string) string {
	return "/node/" + url.PathEscape(id) + "?hit=" + url.QueryEscape(hit)
}

func agentHitBlock(hit, release, title string, blocks []string) (int, error) {
	parts := strings.Split(hit, ".")
	if len(parts) != 5 {
		return 0, ErrAgentInput
	}
	block, e1 := strconv.Atoi(parts[1])
	start, e2 := strconv.Atoi(parts[2])
	end, e3 := strconv.Atoi(parts[3])
	if e1 != nil || e2 != nil || e3 != nil || block < -1 || start < 0 || end <= start {
		return 0, ErrAgentInput
	}
	if parts[0] != release || block >= len(blocks) {
		return 0, ErrAgentStale
	}
	text := normalizeManualText(title)
	if block >= 0 {
		text = blocks[block]
	}
	if end > utf8.RuneCountInString(text) || parts[4] != fmt.Sprintf("%x", sha256.Sum256([]byte(text))) {
		return 0, ErrAgentStale
	}
	return block, nil
}
