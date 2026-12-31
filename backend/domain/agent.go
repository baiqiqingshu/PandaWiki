package domain

import "time"

type AgentGrant struct {
	ID        string    `json:"id"`
	SHA256    string    `json:"sha256"`
	KBID      string    `json:"kb_id"`
	AuthID    uint      `json:"auth_id"`
	Actions   []string  `json:"actions"`
	ExpiresAt time.Time `json:"expires_at"`
}

type AgentReadReq struct {
	ParentID string `json:"parent_id"`
	Cursor   int    `json:"cursor"`
	Query    string `json:"query"`
	NodeID   string `json:"node_id"`
	Hit      string `json:"hit"`
	Before   int    `json:"before"`
	After    int    `json:"after"`
	ImageRef string `json:"image_ref"`
}

type AgentNode struct {
	ID   string     `json:"node_id"`
	Name string     `json:"name"`
	Type NodeType   `json:"type"`
	Path []string   `json:"path,omitempty"`
	Hits []AgentHit `json:"hits,omitempty"`
}

type AgentHit struct {
	ReleaseID string `json:"release_id"`
	Hit       string `json:"hit"`
	Snippet   string `json:"snippet"`
	Link      string `json:"link"`
}

type AgentPageResp struct {
	Nodes      []AgentNode `json:"nodes"`
	NextCursor int         `json:"next_cursor,omitempty"`
}

type AgentContextResp struct {
	Source    AgentNode    `json:"source"`
	ReleaseID string       `json:"release_id"`
	Link      string       `json:"link"`
	Blocks    []AgentBlock `json:"blocks"`
}

type AgentBlock struct {
	Block  int      `json:"block"`
	Text   string   `json:"text"`
	Images []string `json:"images,omitempty"`
}
