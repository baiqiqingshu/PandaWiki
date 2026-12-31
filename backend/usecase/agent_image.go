package usecase

import (
	"bytes"
	"context"
	"crypto/sha256"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"

	"golang.org/x/net/html"

	shareV1 "github.com/chaitin/panda-wiki/api/share/v1"
	"github.com/chaitin/panda-wiki/domain"
	"github.com/chaitin/panda-wiki/utils"
)

type AgentImage struct {
	MIME string
	Data []byte
}

func (u *NodeUsecase) agentContext(ctx context.Context, action string, req domain.AgentReadReq, source domain.AgentNode, node *shareV1.ShareNodeDetailResp) (any, error) {
	blocks, err := ManualBlocks(node.Content, node.Meta.ContentType)
	if err != nil {
		return nil, err
	}
	block, err := agentHitBlock(req.Hit, node.ID, node.Name, blocks)
	if err != nil {
		return nil, err
	}
	images, err := u.agentImages(node, len(blocks))
	if err != nil {
		return nil, err
	}
	resp := domain.AgentContextResp{Source: source, ReleaseID: node.ID, Link: agentLink(source.ID, req.Hit)}
	for i := max(-1, block-req.Before); i <= min(len(blocks)-1, block+req.After); i++ {
		item := domain.AgentBlock{Block: i, Text: node.Name}
		if i >= 0 {
			item.Text = staticFileURLRegex.ReplaceAllString(blocks[i], "[附件]")
		}
		for _, key := range images[i] {
			ref := fmt.Sprintf("%x", sha256.Sum256([]byte(node.ID+"\x00"+key)))
			if action == "image" && ref == req.ImageRef {
				return u.readAgentImage(ctx, key)
			}
			item.Images = append(item.Images, ref)
		}
		resp.Blocks = append(resp.Blocks, item)
	}
	if action == "image" {
		return nil, ErrAgentDenied
	}
	return resp, nil
}

var agentImageFile = regexp.MustCompile(`(?i)^[a-z0-9_-]+\.(png|jpe?g|gif|webp)$`)

// Mirror ManualBlocks' leaf order. Standalone images follow the preceding block
// (the title for a leading image); links, remote URLs and arbitrary keys are ignored.
func (u *NodeUsecase) agentImages(node *shareV1.ShareNodeDetailResp, count int) (map[int][]string, error) {
	content := node.Content
	if node.Meta.ContentType == domain.ContentTypeMD {
		var buf bytes.Buffer
		if err := manualMarkdown.Convert([]byte(content), &buf); err != nil {
			return nil, err
		}
		content = buf.String()
	} else if !utils.IsLikelyHTML(content) {
		content = u.convertMDToHTML(content)
	}
	root, err := html.Parse(strings.NewReader(content))
	if err != nil {
		return nil, err
	}
	images := make(map[int][]string)
	prefix := "/static-file/" + node.KbID + "/"
	block := -1
	var pending []string
	flush := func() {
		if len(pending) > 0 {
			images[block] = append(images[block], pending...)
			pending = nil
		}
	}
	var walk func(*html.Node)
	walk = func(n *html.Node) {
		leaf := false
		if n.Type == html.ElementNode {
			switch n.Data {
			case "p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "pre", "td", "th", "blockquote", "summary":
				flush()
				leaf = true
			case "img":
				for _, attr := range n.Attr {
					name, ok := strings.CutPrefix(attr.Val, prefix)
					if attr.Key == "src" && ok && agentImageFile.MatchString(name) {
						pending = append(pending, node.KbID+"/"+name)
					}
				}
			}
		}
		start := block
		for child := n.FirstChild; child != nil; child = child.NextSibling {
			walk(child)
		}
		if leaf && start == block {
			block++
			flush()
		}
	}
	walk(root)
	flush()
	if block+1 != count {
		return nil, ErrAgentStale
	}
	return images, nil
}

func (u *NodeUsecase) readAgentImage(ctx context.Context, key string) (AgentImage, error) {
	obj, err := u.OpenFile(ctx, key)
	if err != nil {
		return AgentImage{}, err
	}
	defer obj.Close()
	const limit = 12 << 20
	data, err := io.ReadAll(io.LimitReader(obj, limit+1))
	if err != nil {
		return AgentImage{}, err
	}
	if len(data) > limit {
		return AgentImage{}, ErrAgentDenied
	}
	mime := http.DetectContentType(data)
	switch mime {
	case "image/png", "image/jpeg", "image/gif", "image/webp":
		return AgentImage{MIME: mime, Data: data}, nil
	}
	return AgentImage{}, ErrAgentDenied
}
