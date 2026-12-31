package pg

import (
	"context"

	"gorm.io/gorm"

	"github.com/chaitin/panda-wiki/consts"
	"github.com/chaitin/panda-wiki/domain"
)

// ReadableManualReleases 与详情页使用同一快照顺序和当前阅读权限。
// 在同一条查询中读取发布正文与路径，未授权或已删除的节点不参与匹配。
func (r *NodeRepository) ReadableManualReleases(ctx context.Context, kbID string, groups []int) ([]domain.NodeRelease, error) {
	db := r.db.WithContext(ctx)
	latest := db.Model(&domain.KBRelease{}).Select("id").
		Where("kb_id = ?", kbID).Order("created_at DESC, id ASC").Limit(1)
	grants := func(perm consts.NodePermName) *gorm.DB {
		return db.Model(&domain.NodeAuthGroup{}).Select("1").
			Where("node_id = n.id AND auth_group_id IN ? AND perm = ?", groups, perm)
	}
	var nodes []domain.NodeRelease
	err := db.Table("kb_release_node_releases AS link").
		Select("DISTINCT ON (nr.node_id) nr.id, nr.node_id, nr.parent_id, nr.type, nr.name, nr.meta, nr.content, nr.position").
		Joins("JOIN node_releases nr ON nr.id = link.node_release_id AND nr.node_id = link.node_id").
		Joins("JOIN nodes n ON n.id = nr.node_id AND n.kb_id = nr.kb_id").
		Where("link.release_id = (?) AND link.kb_id = nr.kb_id AND nr.kb_id = ?", latest, kbID).
		Where(`(n.permissions->>'visitable' = ? OR
			(n.permissions->>'visitable' = ? AND EXISTS (?)))`,
			consts.NodeAccessPermOpen, consts.NodeAccessPermPartial, grants(consts.NodePermNameVisitable)).
		Where(`(nr.type = ? OR n.permissions->>'visible' = ? OR
			(n.permissions->>'visible' = ? AND EXISTS (?)))`,
			domain.NodeTypeDocument, consts.NodeAccessPermOpen, consts.NodeAccessPermPartial, grants(consts.NodePermNameVisible)).
		Order("nr.node_id, link.id ASC").
		Find(&nodes).Error
	return nodes, err
}
