// Human-in-the-loop Discord CLI for the SlapRF Developer Agent bot account.
//
// Reads DISCORD_DEV_AGENT_TOKEN from env or ~/.config/slaprf/discord-dev-agent.env.
// Never runs as an autonomous daemon; only invoked explicitly on demand during human review.
//
// Usage:
//
//	go -C .agents/skills/discord-developer-agent/scripts run . status
//	go -C .agents/skills/discord-developer-agent/scripts run . inbox [-limit 30] [-all] [-mark-seen]
//	go -C .agents/skills/discord-developer-agent/scripts run . read -channel software-dev [-limit 20]
//	go -C .agents/skills/discord-developer-agent/scripts run . reply -channel software-dev [-reply-to <msgId>] -content "..." [-file /path/to/clip.mp4] [-dry-run]
package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"

	"github.com/bwmarrin/discordgo"
)

const (
	defaultGuildID = "1573225738059124837"
)

type inboxState struct {
	LastSeenByChannel map[string]string `json:"lastSeenByChannel"`
}

type multiStringFlag []string

func (m *multiStringFlag) String() string { return strings.Join(*m, ",") }
func (m *multiStringFlag) Set(v string) error {
	if s := strings.TrimSpace(v); s != "" {
		*m = append(*m, s)
	}
	return nil
}

func loadAgentToken() string {
	if tok := strings.TrimSpace(os.Getenv("DISCORD_DEV_AGENT_TOKEN")); tok != "" {
		return tok
	}
	home, _ := os.UserHomeDir()
	envPath := filepath.Join(home, ".config", "slaprf", "discord-dev-agent.env")
	if raw, err := os.ReadFile(envPath); err == nil {
		for _, line := range strings.Split(string(raw), "\n") {
			line = strings.TrimSpace(line)
			if line == "" || strings.HasPrefix(line, "#") {
				continue
			}
			if k, v, ok := strings.Cut(line, "="); ok && strings.TrimSpace(k) == "DISCORD_DEV_AGENT_TOKEN" {
				if cleaned := strings.Trim(strings.TrimSpace(v), `"'`); cleaned != "" {
					return cleaned
				}
			}
		}
	}
	fatalf("DISCORD_DEV_AGENT_TOKEN not set; save developer agent bot token to %s", envPath)
	return ""
}

func inboxStatePath() string {
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".config", "slaprf", "discord-dev-agent-inbox.json")
}

func loadInboxState() inboxState {
	st := inboxState{LastSeenByChannel: map[string]string{}}
	raw, err := os.ReadFile(inboxStatePath())
	if err != nil {
		return st
	}
	_ = json.Unmarshal(raw, &st)
	if st.LastSeenByChannel == nil {
		st.LastSeenByChannel = map[string]string{}
	}
	return st
}

func saveInboxState(st inboxState) error {
	p := inboxStatePath()
	if err := os.MkdirAll(filepath.Dir(p), 0o700); err != nil {
		return err
	}
	b, err := json.MarshalIndent(st, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(p, b, 0o600)
}

func snowflakeGreater(a, b string) bool {
	if b == "" {
		return a != ""
	}
	ua, ea := strconv.ParseUint(a, 10, 64)
	ub, eb := strconv.ParseUint(b, 10, 64)
	if ea != nil || eb != nil {
		return a > b
	}
	return ua > ub
}

func resolveChannel(channels []*discordgo.Channel, ref string) *discordgo.Channel {
	clean := strings.TrimPrefix(strings.TrimSpace(ref), "#")
	for _, ch := range channels {
		if ch.ID == clean {
			return ch
		}
	}
	for _, ch := range channels {
		if strings.EqualFold(ch.Name, clean) {
			return ch
		}
	}
	fatalf("channel %q not found", ref)
	return nil
}

func sortChans(list []*discordgo.Channel) {
	sort.Slice(list, func(i, j int) bool {
		if list[i].Position != list[j].Position {
			return list[i].Position < list[j].Position
		}
		return list[i].ID < list[j].ID
	})
}

func fatalf(format string, args ...any) {
	fmt.Fprintf(os.Stderr, format+"\n", args...)
	os.Exit(1)
}

func must[T any](v T, err error) T {
	if err != nil {
		fatalf("%v", err)
	}
	return v
}

func main() {
	if len(os.Args) < 2 {
		fatalf("usage: <status|inbox|read|reply> [flags]")
	}
	sub := os.Args[1]
	fs := flag.NewFlagSet(sub, flag.ExitOnError)
	guildID := fs.String("guild-id", defaultGuildID, "Discord Guild ID")

	switch sub {
	case "status":
		_ = fs.Parse(os.Args[2:])
		dg := must(discordgo.New("Bot " + loadAgentToken()))
		me := must(dg.User("@me"))
		g := must(dg.GuildWithCounts(*guildID))
		fmt.Printf("Bot:    %s#%s (ID: %s)\nGuild:  %s (ID: %s)\nCounts: %d members, %d online\n",
			me.Username, me.Discriminator, me.ID, g.Name, g.ID, g.ApproximateMemberCount, g.ApproximatePresenceCount)

	case "inbox":
		limit := fs.Int("limit", 30, "Messages to scan per channel (1-100)")
		showAll := fs.Bool("all", false, "Include previously reviewed messages")
		markSeen := fs.Bool("mark-seen", false, "Advance local reviewed watermark after scanning")
		_ = fs.Parse(os.Args[2:])
		dg := must(discordgo.New("Bot " + loadAgentToken()))
		me := must(dg.User("@me"))
		botNameLower := strings.ToLower(strings.TrimSpace(me.Username))
		chans := must(dg.GuildChannels(*guildID))
		sortChans(chans)
		st := loadInboxState()
		total := 0
		for _, ch := range chans {
			if ch.Type != discordgo.ChannelTypeGuildText && ch.Type != discordgo.ChannelTypeGuildNews {
				continue
			}
			msgs, err := dg.ChannelMessages(ch.ID, *limit, "", "", "")
			if err != nil {
				continue
			}
			lastSeen := ""
			if !*showAll {
				lastSeen = st.LastSeenByChannel[ch.ID]
			}
			newestID := st.LastSeenByChannel[ch.ID]
			for i := len(msgs) - 1; i >= 0; i-- {
				m := msgs[i]
				if snowflakeGreater(m.ID, newestID) {
					newestID = m.ID
				}
				if m.Author == nil || m.Author.ID == me.ID {
					continue
				}
				if !*showAll && !snowflakeGreater(m.ID, lastSeen) {
					continue
				}
				mentioned := false
				for _, u := range m.Mentions {
					if u != nil && u.ID == me.ID {
						mentioned = true
						break
					}
				}
				repliedToBot := m.ReferencedMessage != nil && m.ReferencedMessage.Author != nil && m.ReferencedMessage.Author.ID == me.ID
				lower := strings.ToLower(m.Content)
				keyword := (botNameLower != "" && strings.Contains(lower, botNameLower)) || strings.Contains(lower, "antigravity")
				if !mentioned && !repliedToBot && !keyword {
					continue
				}
				reason := "keyword"
				if mentioned {
					reason = "@mention"
				} else if repliedToBot {
					reason = "reply"
				}
				total++
				fmt.Printf("[%s] #%s (msg=%s, %s) %s (<@%s>):\n  %s\n",
					m.Timestamp.Format("2006-01-02 15:04"), ch.Name, m.ID, reason, m.Author.Username, m.Author.ID, strings.ReplaceAll(m.Content, "\n", "\n  "))
				for _, att := range m.Attachments {
					fmt.Printf("  [attachment] %s (%s)\n", att.Filename, att.URL)
				}
			}
			if *markSeen && newestID != "" {
				st.LastSeenByChannel[ch.ID] = newestID
			}
		}
		if total == 0 {
			fmt.Println("No new messages for the developer agent bot.")
		}
		if *markSeen {
			if err := saveInboxState(st); err != nil {
				fatalf("save inbox state: %v", err)
			}
		}

	case "read":
		chRef := fs.String("channel", "", "Target channel name or ID (required)")
		limit := fs.Int("limit", 25, "Number of recent messages (1-100)")
		_ = fs.Parse(os.Args[2:])
		if strings.TrimSpace(*chRef) == "" {
			fatalf("-channel is required")
		}
		dg := must(discordgo.New("Bot " + loadAgentToken()))
		chans := must(dg.GuildChannels(*guildID))
		target := resolveChannel(chans, *chRef)
		msgs := must(dg.ChannelMessages(target.ID, *limit, "", "", ""))
		for i := len(msgs) - 1; i >= 0; i-- {
			m := msgs[i]
			author := "unknown"
			authorID := ""
			if m.Author != nil {
				author = m.Author.Username
				authorID = m.Author.ID
			}
			fmt.Printf("[%s] (msg=%s) %s (<@%s>): %s\n", m.Timestamp.Format("2006-01-02 15:04"), m.ID, author, authorID, m.Content)
			for _, att := range m.Attachments {
				fmt.Printf("  [attachment] %s (%s)\n", att.Filename, att.URL)
			}
		}

	case "reply":
		chRef := fs.String("channel", "", "Target channel name or ID (required)")
		replyTo := fs.String("reply-to", "", "Optional message ID to quote-reply to")
		content := fs.String("content", "", "Message content")
		dryRun := fs.Bool("dry-run", false, "Preview without sending")
		var files multiStringFlag
		fs.Var(&files, "file", "Local file path to attach (repeatable)")
		_ = fs.Parse(os.Args[2:])
		if strings.TrimSpace(*chRef) == "" {
			fatalf("-channel is required")
		}
		if strings.TrimSpace(*content) == "" && len(files) == 0 {
			fatalf("-content or -file is required")
		}
		if *dryRun {
			fmt.Printf("[dry-run] channel=%s replyTo=%s files=%v\n%s\n", *chRef, *replyTo, files, *content)
			return
		}
		dg := must(discordgo.New("Bot " + loadAgentToken()))
		chans := must(dg.GuildChannels(*guildID))
		target := resolveChannel(chans, *chRef)
		send := &discordgo.MessageSend{
			Content: *content,
		}
		if strings.TrimSpace(*replyTo) != "" {
			send.Reference = &discordgo.MessageReference{
				MessageID: strings.TrimSpace(*replyTo),
				ChannelID: target.ID,
				GuildID:   *guildID,
			}
		}
		var openFiles []*os.File
		defer func() {
			for _, f := range openFiles {
				_ = f.Close()
			}
		}()
		for _, p := range files {
			f := must(os.Open(p))
			openFiles = append(openFiles, f)
			send.Files = append(send.Files, &discordgo.File{
				Name:   filepath.Base(p),
				Reader: f,
			})
		}
		msg := must(dg.ChannelMessageSendComplex(target.ID, send))
		fmt.Printf("Posted developer agent reply id=%s in #%s\n", msg.ID, target.Name)

	default:
		fatalf("unknown command %q", sub)
	}
}
