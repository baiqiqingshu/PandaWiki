package usecase

import (
	"context"
	"fmt"
	"io"
	"net/url"
	"slices"
	"strings"

	"github.com/google/uuid"
	"github.com/minio/minio-go/v7"
	"golang.org/x/net/html"

	"github.com/chaitin/panda-wiki/consts"
	"github.com/chaitin/panda-wiki/domain"
	"github.com/chaitin/panda-wiki/utils"
)

func (u *NodeUsecase) OpenFile(ctx context.Context, key string) (*minio.Object, error) {
	return u.s3Client.GetObject(ctx, domain.Bucket, key, minio.GetObjectOptions{})
}

func matchesFile(raw, key string) bool {
	link, err := url.Parse(raw)
	return err == nil && link.Path == "/static-file/"+key &&
		(link.Scheme == "" || link.Scheme == "http" || link.Scheme == "https")
}

// A filename in a code example or comment is not an attachment grant.
func referencesFile(content, contentType, key string) (bool, error) {
	if !strings.Contains(content, "/static-file/") {
		return false, nil
	}
	if contentType == domain.ContentTypeMD || !utils.IsLikelyHTML(content) {
		var rendered strings.Builder
		if err := manualMarkdown.Convert([]byte(content), &rendered); err != nil {
			return false, fmt.Errorf("render file references: %w", err)
		}
		content = rendered.String()
	}
	z := html.NewTokenizer(strings.NewReader(content))
	for {
		switch z.Next() {
		case html.ErrorToken:
			if z.Err() == io.EOF {
				return false, nil
			}
			return false, z.Err()
		case html.StartTagToken, html.SelfClosingTagToken:
			for _, attr := range z.Token().Attr {
				switch attr.Key {
				case "src", "href", "poster", "data-src", "data-url", "data-href":
					if matchesFile(attr.Val, key) {
						return true, nil
					}
				}
			}
		}
	}
}

// The old upload endpoint generated a random directory when kb_id was omitted.
// Never treat another existing library's directory as one of those legacy uploads.
func (u *NodeUsecase) FileBelongsToSite(ctx context.Context, kbID, key string) (bool, error) {
	dir, _, ok := strings.Cut(key, "/")
	if !ok || kbID == "" {
		return false, nil
	}
	if dir == kbID {
		return true, nil
	}
	if uuid.Validate(dir) != nil {
		return false, nil
	}
	ids, err := u.kbRepo.GetKnowledgeBaseIds(ctx)
	return err == nil && !slices.Contains(ids, dir), err
}

func (u *NodeUsecase) PublicBrandFile(ctx context.Context, kbID, key string) (bool, error) {
	apps, err := u.appRepo.GetAppList(ctx, kbID)
	if err != nil {
		return false, fmt.Errorf("load site branding: %w", err)
	}
	for _, app := range apps {
		s := app.Settings
		if app.Type == domain.AppTypeWeb && (matchesFile(s.Icon, key) || matchesFile(s.FooterSettings.BrandLogo, key)) {
			return true, nil
		}
		if (app.Type == domain.AppTypeWeb || app.Type == domain.AppTypeWidget) &&
			s.WidgetBotSettings.IsOpen && matchesFile(s.WidgetBotSettings.BtnLogo, key) {
			return true, nil
		}
	}
	return false, nil
}

// Use the same current release and reader grants as manual search. A shared
// resource needs one authorized reference, not permission to every referrer.
func (u *NodeUsecase) ReadableFile(ctx context.Context, kbID, key string, authID uint) (bool, error) {
	groups, err := u.authRepo.GetAuthGroupIdsWithParentsByAuthId(ctx, authID)
	if err != nil {
		return false, fmt.Errorf("get file reader groups: %w", err)
	}
	releases, err := u.nodeRepo.ReadableManualReleases(ctx, kbID, groups)
	if err != nil {
		return false, fmt.Errorf("load file references: %w", err)
	}
	for _, release := range releases {
		if release.Type == domain.NodeTypeDocument {
			found, err := referencesFile(release.Content, release.Meta.ContentType, key)
			if err != nil || found {
				return found, err
			}
		}
	}
	return false, nil
}

func (u *NodeUsecase) EditableFile(ctx context.Context, key string) (bool, error) {
	dir, _, ok := strings.Cut(key, "/")
	if !ok {
		return false, nil
	}
	ids, err := u.kbRepo.GetKnowledgeBaseIds(ctx)
	if err != nil {
		return false, err
	}
	legacy := !slices.Contains(ids, dir)
	if legacy && uuid.Validate(dir) != nil {
		return false, nil
	}
	for _, id := range ids {
		if !legacy && dir != id {
			continue
		}
		perm, err := u.kbRepo.GetKBPermByUserId(ctx, id)
		if err != nil {
			return false, err
		}
		if perm != consts.UserKBPermissionFullControl && perm != consts.UserKBPermissionDocManage {
			continue
		}
		if !legacy {
			return true, nil
		}
		brand, err := u.PublicBrandFile(ctx, id, key)
		if err != nil || brand {
			return brand, err
		}
		nodes, err := u.nodeRepo.GetList(ctx, &domain.GetNodeListReq{KBID: id, Search: "/static-file/" + key})
		if err != nil {
			return false, err
		}
		for _, node := range nodes {
			draft, err := u.nodeRepo.GetNodeByID(ctx, node.ID)
			if err != nil {
				return false, err
			}
			if draft.KBID == id {
				found, err := referencesFile(draft.Content, draft.Meta.ContentType, key)
				if err != nil || found {
					return found, err
				}
			}
		}
	}
	return false, nil
}
