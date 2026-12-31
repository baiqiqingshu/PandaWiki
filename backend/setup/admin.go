package setup

import (
	"context"
	"fmt"

	"github.com/google/uuid"

	"github.com/chaitin/panda-wiki/consts"
	"github.com/chaitin/panda-wiki/domain"
	"github.com/chaitin/panda-wiki/log"
	repo "github.com/chaitin/panda-wiki/repo/pg"
	"github.com/chaitin/panda-wiki/store/pg"
)

// InitAdmin is only called under the migration lock after the empty database check.
func InitAdmin(db *pg.DB, logger *log.Logger, password string) error {
	user := &domain.User{
		ID:       uuid.NewString(),
		Account:  "admin",
		Password: password,
		Role:     consts.UserRoleAdmin,
	}
	if err := repo.NewUserRepository(db, logger).CreateUser(context.Background(), user, consts.LicenseEditionFree); err != nil {
		return fmt.Errorf("initialize admin: %w", err)
	}
	return nil
}
