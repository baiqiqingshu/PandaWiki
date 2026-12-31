package pg

import (
	"context"
	"database/sql"
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"strings"

	"github.com/golang-migrate/migrate/v4"
	migratePG "github.com/golang-migrate/migrate/v4/database/postgres"
	"github.com/golang-migrate/migrate/v4/source/iofs"
	"gorm.io/gorm"
)

//go:embed migration/*.up.sql
var migrations embed.FS

func targetVersion() (int, error) {
	files, err := fs.Glob(migrations, "migration/*.up.sql")
	if err != nil || len(files) == 0 {
		return 0, errors.New("missing embedded SQL migrations")
	}
	for i, file := range files {
		if !strings.HasPrefix(file, fmt.Sprintf("migration/%06d_", i+1)) {
			return 0, fmt.Errorf("non-contiguous SQL migration: %s", file)
		}
	}
	return len(files), nil
}

// CheckVersion never creates migration tables, even on an empty database.
func (db *DB) CheckVersion(upgrading bool) error {
	target, err := targetVersion()
	if err != nil {
		return err
	}
	var rows []struct {
		Version int
		Dirty   bool
		Schema  string
	}
	if err := db.Raw("SELECT version, dirty, current_schema() AS schema FROM public.schema_migrations").Scan(&rows).Error; err != nil {
		return fmt.Errorf("read SQL migration state (empty database requires migrate --init): %w", err)
	}
	if len(rows) != 1 {
		return fmt.Errorf("invalid schema_migrations row count: %d", len(rows))
	}
	state := rows[0]
	// 000040 is the last pre-manual schema; older branches require separate validation.
	if state.Schema != "public" || state.Dirty || state.Version < 40 || state.Version > target || (!upgrading && state.Version != target) {
		return fmt.Errorf("incompatible schema %q: SQL version=%d dirty=%t target=%d", state.Schema, state.Version, state.Dirty, target)
	}
	return nil
}

// Migrate pins the session until SQL, Go migrations and first-install work finish.
// Closing the dedicated pool also releases the session lock on every failure path.
func Migrate(dsn string, init bool, preflight, finish func(*DB) error) error {
	db, err := open(dsn)
	if err != nil {
		return err
	}
	pool, err := db.DB.DB()
	if err != nil {
		return err
	}
	defer pool.Close()
	return db.Connection(func(tx *gorm.DB) error {
		conn := tx.Statement.ConnPool.(*sql.Conn)
		tx = tx.Session(&gorm.Session{NewDB: true})
		locked := &DB{DB: tx}
		var acquired bool
		if err := tx.Raw("SELECT pg_try_advisory_lock(7241937684501)").Scan(&acquired).Error; err != nil {
			return fmt.Errorf("acquire migration lock: %w", err)
		}
		if !acquired {
			return errors.New("another PandaWiki migration is running")
		}
		if init {
			var empty bool
			if err := tx.Raw(`SELECT current_schema() = 'public' AND NOT EXISTS (
				SELECT 1 FROM pg_class c JOIN pg_namespace n ON c.relnamespace = n.oid
				WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
			)`).Scan(&empty).Error; err != nil {
				return fmt.Errorf("check empty database: %w", err)
			}
			if !empty {
				return errors.New("--init requires an empty database with public as current schema")
			}
		} else {
			if err := locked.CheckVersion(true); err != nil {
				return err
			}
			if err := preflight(locked); err != nil {
				return err
			}
		}
		src, err := iofs.New(migrations, "migration")
		if err != nil {
			return err
		}
		driver, err := migratePG.WithConnection(context.Background(), conn, &migratePG.Config{SchemaName: "public"})
		if err != nil {
			return fmt.Errorf("initialize SQL migration: %w", err)
		}
		m, err := migrate.NewWithInstance("iofs", src, "postgres", driver)
		if err != nil {
			return err
		}
		defer m.Close()
		if err := m.Up(); err != nil && !errors.Is(err, migrate.ErrNoChange) {
			return fmt.Errorf("apply SQL migrations: %w", err)
		}
		if err := locked.CheckVersion(false); err != nil {
			return err
		}
		return finish(locked)
	})
}
