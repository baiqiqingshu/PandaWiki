package migration

import (
	"fmt"

	"github.com/chaitin/panda-wiki/log"
	"github.com/chaitin/panda-wiki/migration/fns"
	"github.com/chaitin/panda-wiki/store/pg"
)

// DatabaseFuncs builds the registry without initializing storage, queues or models.
// Outside manual mode only use it for name checks; full execution needs Wire.
func DatabaseFuncs(logger *log.Logger) *MigrationFuncs {
	return &MigrationFuncs{
		NodeMigration:                       fns.NewMigrationNodeVersion(logger, nil, nil, nil),
		BotAuthMigration:                    fns.NewMigrationCreateBotAuth(logger),
		FixGroupIdsMigration:                fns.NewMigrationFixGroupIds(logger, nil),
		UpdateNodeStatusUnreleasedMigration: fns.NewMigrationUpdateNodeStatusUnreleased(logger),
		CreateFirstNavs:                     fns.NewMigrationCreateFirstNavs(logger),
	}
}

func (mf *MigrationFuncs) CheckHistory(db *pg.DB, upgrading bool) error {
	var names []string
	if err := db.Table("public.migrations").Order("id").Pluck("name", &names).Error; err != nil {
		return fmt.Errorf("read Go migration history: %w", err)
	}
	required := mf.GetMigrationFuncs()
	known := map[string]bool{mf.BotAuthMigration.Name: true, mf.FixGroupIdsMigration.Name: true}
	for _, step := range required {
		known[step.Name] = true
	}
	done := make(map[string]bool)
	for _, name := range names {
		if !known[name] || done[name] {
			return fmt.Errorf("unexpected Go migration: %q", name)
		}
		done[name] = true
	}
	pending := false
	for _, step := range required {
		if !done[step.Name] {
			if !upgrading {
				return fmt.Errorf("pending Go migration: %s", step.Name)
			}
			pending = true
		} else if pending {
			return fmt.Errorf("incomplete Go migration history before %s", step.Name)
		}
	}
	var hasUsers bool
	if err := db.Raw("SELECT EXISTS (SELECT FROM public.users)").Scan(&hasUsers).Error; err != nil {
		return fmt.Errorf("check existing users: %w", err)
	}
	if !hasUsers {
		return fmt.Errorf("database has no users; verify the target and installation state")
	}
	if upgrading {
		var valid bool
		if err := db.Raw(`SELECT EXISTS (SELECT FROM public.knowledge_bases)
			AND (? OR NOT EXISTS (SELECT FROM public.kb_releases))
			AND (? OR NOT EXISTS (SELECT FROM public.navs))`,
			done[mf.NodeMigration.Name], done[mf.CreateFirstNavs.Name]).Scan(&valid).Error; err != nil {
			return fmt.Errorf("check upgrade baseline: %w", err)
		}
		if !valid {
			return fmt.Errorf("empty site or migration history inconsistent with existing releases/navs")
		}
		// Match the 000041 unique index: empty strings conflict, NULLs do not.
		var duplicates bool
		if err := db.Raw(`SELECT EXISTS (
			SELECT 1 FROM public.auths
			WHERE kb_id IS NOT NULL AND source_type IS NOT NULL AND union_id IS NOT NULL
			GROUP BY kb_id, source_type, union_id HAVING COUNT(*) > 1
		)`).Scan(&duplicates).Error; err != nil {
			return fmt.Errorf("check duplicate auths identities before migration 000041: %w", err)
		}
		if duplicates {
			return fmt.Errorf("migration 000041 blocked: duplicate auths (kb_id, source_type, union_id) would violate auths_kb_source_union_unique; review permissions and resolve duplicates before retrying")
		}
	}
	return nil
}
