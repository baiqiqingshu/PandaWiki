package usecase

import (
	"bytes"
	"cmp"
	"context"
	"crypto/sha256"
	"fmt"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/extension"
	"github.com/yuin/goldmark/renderer/html"
	xhtml "golang.org/x/net/html"

	"github.com/chaitin/panda-wiki/domain"
	"github.com/chaitin/panda-wiki/repo/pg"
	"github.com/chaitin/panda-wiki/utils"
)

// SearchManual 只接受调用方已授权的知识库和读者身份，0 与阅读页匿名身份一致。
// 不依赖聊天、向量库或可回答权限。limit 为返回文档数，每篇保留全部命中。
func SearchManual(ctx context.Context, nodes *pg.NodeRepository, auth *pg.AuthRepo, kbID string, authID uint, query string, limit int) ([]domain.ManualSearchResult, error) {
	results := make([]domain.ManualSearchResult, 0)
	query = strings.ToLower(normalizeManualText(query))
	if query == "" || limit <= 0 {
		return results, nil
	}
	groups, err := auth.GetAuthGroupIdsWithParentsByAuthId(ctx, authID)
	if err != nil {
		return nil, fmt.Errorf("get reader groups: %w", err)
	}
	releases, err := nodes.ReadableManualReleases(ctx, kbID, groups)
	if err != nil {
		return nil, fmt.Errorf("get readable manual releases: %w", err)
	}

	folders := make(map[string]*domain.NodeRelease)
	var docs []*domain.NodeRelease
	titleMatches := make(map[string]bool)
	for i := range releases {
		node := &releases[i]
		switch node.Type {
		case domain.NodeTypeFolder:
			folders[node.NodeID] = node
		case domain.NodeTypeDocument:
			docs = append(docs, node)
			titleMatches[node.NodeID] = strings.Contains(strings.ToLower(normalizeManualText(node.Name)), query)
		}
	}
	// 标题优先，同级按发布位置、节点 ID 稳定排序。只对实际匹配的文档计数。
	slices.SortStableFunc(docs, func(a, b *domain.NodeRelease) int {
		if titleMatches[a.NodeID] != titleMatches[b.NodeID] {
			if titleMatches[a.NodeID] {
				return -1
			}
			return 1
		}
		return cmp.Compare(a.Position, b.Position)
	})
	for _, node := range docs {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		blocks, err := ManualBlocks(node.Content, node.Meta.ContentType)
		if err != nil {
			return nil, fmt.Errorf("extract manual blocks for %s: %w", node.ID, err)
		}
		hits := manualHits(normalizeManualText(node.Name), query, node.ID, -1)
		for i, block := range blocks {
			hits = append(hits, manualHits(block, query, node.ID, i)...)
		}
		if len(hits) == 0 {
			continue
		}
		path := []string{node.Name}
		for p := folders[node.ParentID]; p != nil && len(path) <= len(folders); p = folders[p.ParentID] {
			path = append(path, p.Name)
		}
		slices.Reverse(path)
		results = append(results, domain.ManualSearchResult{
			NodeContentChunkSSE: domain.NodeContentChunkSSE{
				NodeID: node.NodeID, Name: node.Name, Emoji: node.Meta.Emoji,
				Summary: hits[0].Snippet, NodePathNames: path,
			},
			Hits: hits,
		})
		if len(results) == limit {
			break
		}
	}
	return results, nil
}

// 与浏览器 /\s+/ 和 trim 一致：包括 BOM，不包括 U+0085。
func normalizeManualText(text string) string {
	return strings.Join(strings.FieldsFunc(text, func(r rune) bool {
		return r == '\uFEFF' || (r != '\u0085' && unicode.IsSpace(r))
	}), " ")
}

// Markdown 内嵌 HTML 仅用于解析 DOM，不直接返回给客户端。
var manualMarkdown = goldmark.New(
	goldmark.WithExtensions(extension.GFM),
	goldmark.WithRendererOptions(html.WithUnsafe()),
)

// ManualBlocks 返回正文叶子块，保留空块以维持与阅读端一致的序号。
func ManualBlocks(content, contentType string) ([]string, error) {
	if contentType == domain.ContentTypeMD {
		var buf bytes.Buffer
		if err := manualMarkdown.Convert([]byte(content), &buf); err != nil {
			return nil, err
		}
		content = buf.String()
	} else if !utils.IsLikelyHTML(content) {
		// 旧版未标注 Markdown 的正文沿用阅读详情的无状态转换。
		content = new(NodeUsecase).convertMDToHTML(content)
	}
	root, err := xhtml.Parse(strings.NewReader(content))
	if err != nil {
		return nil, err
	}
	var blocks []string
	var text strings.Builder
	var walk func(*xhtml.Node) bool
	walk = func(n *xhtml.Node) bool {
		if n.Type == xhtml.TextNode {
			text.WriteString(n.Data)
			return false
		}
		start := text.Len()
		hasBlock := false
		for child := n.FirstChild; child != nil; child = child.NextSibling {
			if walk(child) {
				hasBlock = true
			}
		}
		if n.Type == xhtml.ElementNode && !hasBlock {
			switch n.Data {
			case "p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "pre", "td", "th", "blockquote", "summary":
				blocks = append(blocks, normalizeManualText(text.String()[start:]))
				return true
			}
		}
		return hasBlock
	}
	walk(root)
	return blocks, nil
}

func manualHits(text, query, releaseID string, block int) []domain.ManualSearchHit {
	// 逐码点小写映射保证码点数不变；字面查找不解释 %、_ 或正则符号。
	rest := strings.ToLower(text)
	if !strings.Contains(rest, query) {
		return nil
	}
	checksum := fmt.Sprintf("%x", sha256.Sum256([]byte(text)))
	runes := []rune(text)
	width := utf8.RuneCountInString(query)
	var hits []domain.ManualSearchHit
	for offset := 0; ; {
		before, after, ok := strings.Cut(rest, query)
		if !ok {
			break
		}
		start := offset + utf8.RuneCountInString(before)
		end := start + width
		hits = append(hits, domain.ManualSearchHit{
			Block: block, Start: start, End: end, Checksum: checksum, ReleaseID: releaseID,
			Snippet: string(runes[max(0, start-40):min(len(runes), end+40)]),
		})
		rest, offset = after, end
	}
	return hits
}
