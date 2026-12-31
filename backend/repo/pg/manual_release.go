package pg

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/lib/pq"
	"github.com/samber/lo"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"github.com/chaitin/panda-wiki/domain"
)

func (r *KnowledgeBaseRepository) PublishManualRelease(ctx context.Context, release *domain.KBRelease, nodeIDs []string) error {
	return r.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		return PublishManualReleaseTx(tx, release, nodeIDs)
	})
}

// PublishManualReleaseTx also runs inside the legacy node migration's transaction.
func PublishManualReleaseTx(tx *gorm.DB, release *domain.KBRelease, nodeIDs []string) error {
	// Serialize publishers before reading the previous snapshot or assigning a timestamp.
	kbID := release.KBID
	var kb domain.KnowledgeBase
	if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Select("id").
		Where("id = ?", kbID).First(&kb).Error; err != nil {
		return fmt.Errorf("lock knowledge base %s: %w", kbID, err)
	}
	var previous domain.KBRelease
	if err := tx.Where("kb_id = ?", kbID).Order("created_at DESC, id ASC").Limit(1).
		Find(&previous).Error; err != nil {
		return fmt.Errorf("read previous release: %w", err)
	}
	release.ID = uuid.NewString()
	release.CreatedAt = time.Now()
	if !release.CreatedAt.After(previous.CreatedAt.Add(time.Microsecond)) {
		release.CreatedAt = previous.CreatedAt.Add(time.Microsecond)
	}

	// Carry forward only versions actually linked to the previous publication.
	// A stale unlinked version or a draft move must not become visible by accident.
	nodeIDs = lo.Uniq(nodeIDs)
	var links []domain.KBReleaseNodeRelease
	if previous.ID != "" {
		query := tx.Table("kb_release_node_releases AS link").
			Select("link.node_id, link.node_release_id, link.nav_id").
			Joins("JOIN nodes n ON n.id = link.node_id AND n.kb_id = link.kb_id").
			Joins("JOIN node_releases nr ON nr.id = link.node_release_id AND nr.node_id = n.id AND nr.kb_id = n.kb_id").
			Where("link.kb_id = ? AND link.release_id = ?", kbID, previous.ID)
		if len(nodeIDs) > 0 {
			query = query.Where("NOT (link.node_id = ANY(?))", pq.Array(nodeIDs))
		}
		if err := query.Find(&links).Error; err != nil {
			return fmt.Errorf("copy release links: %w", err)
		}
	}
	if len(nodeIDs) > 0 {
		// UPDATE RETURNING snapshots the exact rows locked by the status change.
		var nodes []domain.Node
		if err := tx.Model(&nodes).Clauses(clause.Returning{}).
			Where("kb_id = ? AND id = ANY(?)", kbID, pq.Array(nodeIDs)).
			Update("status", domain.NodeStatusPublished).Error; err != nil {
			return fmt.Errorf("publish nodes: %w", err)
		}
		if len(nodes) != len(nodeIDs) {
			return fmt.Errorf("some requested nodes are missing from knowledge base %s", kbID)
		}
		versions := make([]*domain.NodeRelease, len(nodes))
		for i := range nodes {
			versions[i] = newNodeRelease(&nodes[i], release.PublisherId)
			links = append(links, domain.KBReleaseNodeRelease{
				NodeID: nodes[i].ID, NodeReleaseID: versions[i].ID, NavID: nodes[i].NavId,
			})
		}
		if err := tx.CreateInBatches(&versions, 100).Error; err != nil {
			return fmt.Errorf("create node versions: %w", err)
		}
	}
	if err := tx.Create(release).Error; err != nil {
		return fmt.Errorf("create release: %w", err)
	}
	for i := range links {
		links[i].ID = uuid.NewString()
		links[i].KBID = kbID
		links[i].ReleaseID = release.ID
		links[i].CreatedAt = release.CreatedAt
	}
	if len(links) > 0 {
		if err := tx.CreateInBatches(&links, 2000).Error; err != nil {
			return fmt.Errorf("link node versions: %w", err)
		}
	}
	return snapshotNavs(tx, release)
}
