package main

import (
	"flag"
	"fmt"
	"os"
	"strings"

	"github.com/chaitin/panda-wiki/config"
	"github.com/chaitin/panda-wiki/log"
	"github.com/chaitin/panda-wiki/migration"
	"github.com/chaitin/panda-wiki/setup"
	"github.com/chaitin/panda-wiki/store/pg"
)

func main() {
	initDB := flag.Bool("init", false, "initialize an empty database and create admin")
	check := flag.Bool("check", false, "check runtime database compatibility without writes")
	flag.Parse()
	if flag.NArg() != 0 || (*initDB && *check) {
		flag.Usage()
		os.Exit(2)
	}
	if err := run(*initDB, *check); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(initDB, check bool) error {
	cfg, err := config.NewConfig()
	if err != nil {
		return err
	}
	logger := log.NewLogger(cfg)
	funcs := migration.DatabaseFuncs(logger)
	if check {
		db, err := pg.NewDB(cfg)
		if err != nil {
			return err
		}
		return funcs.CheckHistory(db, false)
	}
	if initDB && (strings.TrimSpace(cfg.AdminPassword) == "" || len(cfg.AdminPassword) > 72) {
		return fmt.Errorf("--init requires a nonempty ADMIN_PASSWORD of at most 72 bytes")
	}
	if dsn := os.Getenv("MIGRATION_PG_DSN"); dsn != "" {
		cfg.PG.DSN = dsn
		// The legacy full-mode Wire graph reads its own config.
		if err := os.Setenv("PG_DSN", dsn); err != nil {
			return err
		}
	}
	return pg.Migrate(cfg.PG.DSN, initDB, func(db *pg.DB) error {
		return funcs.CheckHistory(db, true)
	}, func(db *pg.DB) error {
		manager, err := migration.NewManager(db, logger, funcs)
		if err != nil {
			return err
		}
		if !config.IsManualMode() {
			app, err := createApp()
			if err != nil {
				return err
			}
			manager = app.MigrationManager
		}
		if err := manager.Execute(); err != nil {
			return err
		}
		if initDB {
			if err := setup.InitAdmin(db, logger, cfg.AdminPassword); err != nil {
				return err
			}
		}
		return funcs.CheckHistory(db, false)
	})
}
