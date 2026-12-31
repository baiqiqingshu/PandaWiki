package config

import (
	"os"
	"strings"
)

func IsManualMode() bool {
	return strings.EqualFold(strings.TrimSpace(os.Getenv("MANUAL_MODE")), "true")
}
