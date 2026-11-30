// SlapRF Discord Server Administration CLI built on github.com/bwmarrin/discordgo.
//
// Reads DISCORD_BOT_TOKEN from DISCORD_BOT_TOKEN env var or ~/.config/slaprf/discord.env.
//
// Usage:
//
//	go -C .agents/skills/discord-admin/scripts run . status
//	go -C .agents/skills/discord-admin/scripts run . list-channels
//	go -C .agents/skills/discord-admin/scripts run . read-messages -channel general -limit 20
//	go -C .agents/skills/discord-admin/scripts run . create-channel -name ux-ui-design -topic "..."
//	go -C .agents/skills/discord-admin/scripts run . update-channel -channel ux-ui-design -position 6
//	go -C .agents/skills/discord-admin/scripts run . post-message -channel ux-ui-design -pin -content "..."
//	go -C .agents/skills/discord-admin/scripts run . announce-release -tag v0.0.22 -notes ../../../../docs/releases/v0.0.22.md
package main

import (
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"

	"github.com/bwmarrin/discordgo"
)

const (
	defaultGuildID             = "1573225738059124837"
	defaultAnnouncementsChanID = "1573226493629300736"
	botAppID                   = "1573393823617515624"
	discordMaxMessageRunes     = 2000
	youtubePlaylistURL         = "https://www.youtube.com/playlist?list=PLEYSmMR_O0r8"
)

var channelTypeByName = map[string]discordgo.ChannelType{
	"text":     discordgo.ChannelTypeGuildText,
	"voice":    discordgo.ChannelTypeGuildVoice,
	"category": discordgo.ChannelTypeGuildCategory,
	"news":     discordgo.ChannelTypeGuildNews,
	"forum":    discordgo.ChannelTypeGuildForum,
}

var ghAlertHeaderRe = regexp.MustCompile(`^>\s*\[!(TIP|IMPORTANT|NOTE|WARNING|CAUTION)\]\s*$`)

// formatReleaseAnnouncement converts GitHub release notes Markdown (`docs/releases/vX.Y.Z.md`)
// into clean Discord-native Markdown (< 2000 runes, no raw pipe tables or `[!TIP]` markers).
func formatReleaseAnnouncement(tag, rawNotes, repoFullName string) string {
	cleanTag := strings.TrimSpace(tag)
	if repoFullName == "" {
		repoFullName = "kaack/SlapRF"
	}
	releaseURL := fmt.Sprintf("https://github.com/%s/releases/tag/%s", repoFullName, cleanTag)

	var out []string
	out = append(out, fmt.Sprintf("## 🚀 SlapRF %s Released", cleanTag))
	out = append(out, "")
	out = append(out, fmt.Sprintf("**Downloads & Release Notes:** %s", releaseURL))
	out = append(out, fmt.Sprintf("**Browser Demo:** <https://slaprf.app> · **Docs:** <https://slaprf.app/docs/> · **Tutorials:** <%s>", youtubePlaylistURL))

	lines := strings.Split(strings.ReplaceAll(rawNotes, "\r\n", "\n"), "\n")
	var bodyLines []string
	var calloutLines []string
	for _, rawLine := range lines {
		trimmed := strings.TrimSpace(rawLine)
		if trimmed == "---" {
			continue
		}
		if strings.HasPrefix(trimmed, "**Full Changelog**:") || strings.HasPrefix(trimmed, "**Full Changelog:**") {
			continue
		}
		if ghAlertHeaderRe.MatchString(trimmed) {
			continue
		}
		if strings.HasPrefix(trimmed, ">") {
			calloutLines = append(calloutLines, trimmed)
			continue
		}
		// Convert 2-column Markdown table rows (`| **Feature** | Description |`) into Discord bullets.
		if strings.HasPrefix(trimmed, "|") && strings.HasSuffix(trimmed, "|") {
			cells := strings.Split(trimmed[1:len(trimmed)-1], "|")
			if len(cells) >= 2 {
				c0 := strings.TrimSpace(cells[0])
				c1 := strings.TrimSpace(cells[1])
				// Skip header row (`Feature | What Changed`) and alignment row (`:--- | :---`).
				if strings.EqualFold(c0, "Feature") || strings.HasPrefix(c0, ":") || strings.HasPrefix(c0, "-") {
					continue
				}
				bodyLines = append(bodyLines, fmt.Sprintf("- %s · %s", c0, c1))
				continue
			}
		}
		bodyLines = append(bodyLines, strings.TrimRight(rawLine, " \t"))
	}

	// Collapse consecutive blank lines so spacing stays tight in Discord chat.
	prevBlank := false
	for _, bl := range bodyLines {
		isBlank := strings.TrimSpace(bl) == ""
		if isBlank {
			if prevBlank {
				continue
			}
			prevBlank = true
			out = append(out, "")
			continue
		}
		prevBlank = false
		out = append(out, bl)
	}

	calloutBlock := ""
	if len(calloutLines) > 0 {
		calloutBlock = "\n\n" + strings.Join(calloutLines, "\n")
	}

	fullMsg := strings.TrimSpace(strings.Join(out, "\n")) + calloutBlock
	if len([]rune(fullMsg)) <= discordMaxMessageRunes {
		return fullMsg
	}

	suffix := calloutBlock + fmt.Sprintf("\n\nFull release notes: <%s>", releaseURL)
	budget := discordMaxMessageRunes - len([]rune(suffix)) - 4
	bodyOnly := strings.TrimSpace(strings.Join(out, "\n"))
	runes := []rune(bodyOnly)
	if len(runes) > budget && budget > 0 {
		truncated := strings.TrimSpace(string(runes[:budget]))
		if nl := strings.LastIndex(truncated, "\n"); nl > budget/2 {
			truncated = strings.TrimSpace(truncated[:nl])
		}
		// Drop a trailing bare section header (e.g. `### 🩹 Bug Fixes`) if all of its bullets got trimmed.
		if lastNL := strings.LastIndex(truncated, "\n"); lastNL >= 0 {
			lastLine := strings.TrimSpace(truncated[lastNL+1:])
			if strings.HasPrefix(lastLine, "### ") {
				truncated = strings.TrimSpace(truncated[:lastNL])
			}
		}
		return truncated + "\n..." + suffix
	}
	return bodyOnly + suffix
}

func loadBotToken() string {
	if tok := strings.TrimSpace(os.Getenv("DISCORD_BOT_TOKEN")); tok != "" {
		return tok
	}
	home, _ := os.UserHomeDir()
	envPath := filepath.Join(home, ".config", "slaprf", "discord.env")
	if raw, err := os.ReadFile(envPath); err == nil {
		for _, line := range strings.Split(string(raw), "\n") {
			line = strings.TrimSpace(line)
			if line == "" || strings.HasPrefix(line, "#") {
				continue
			}
			if k, v, ok := strings.Cut(line, "="); ok && strings.TrimSpace(k) == "DISCORD_BOT_TOKEN" {
				if cleaned := strings.Trim(strings.TrimSpace(v), `"'`); cleaned != "" {
					return cleaned
				}
			}
		}
	}
	fatalf("DISCORD_BOT_TOKEN not set; save token for App ID %s to %s", botAppID, envPath)
	return ""
}

func resolveChannel(channels []*discordgo.Channel, ref string, wantCategory bool) *discordgo.Channel {
	clean := strings.TrimPrefix(strings.TrimSpace(ref), "#")
	for _, ch := range channels {
		if (!wantCategory || ch.Type == discordgo.ChannelTypeGuildCategory) && ch.ID == clean {
			return ch
		}
	}
	for _, ch := range channels {
		if (!wantCategory || ch.Type == discordgo.ChannelTypeGuildCategory) && strings.EqualFold(ch.Name, clean) {
			return ch
		}
	}
	fatalf("channel/category %q not found", ref)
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
		fatalf("usage: <status|list-channels|read-messages|create-channel|update-channel|post-message|announce-release> [flags]")
	}
	sub := os.Args[1]
	fs := flag.NewFlagSet(sub, flag.ExitOnError)
	guildID := fs.String("guild-id", defaultGuildID, "Discord Guild ID")

	switch sub {
	case "status":
		_ = fs.Parse(os.Args[2:])
		dg := must(discordgo.New("Bot " + loadBotToken()))
		me := must(dg.User("@me"))
		g := must(dg.GuildWithCounts(*guildID))
		fmt.Printf("Bot:    %s#%s (ID: %s)\nGuild:  %s (ID: %s)\nCounts: %d members, %d online\n",
			me.Username, me.Discriminator, me.ID, g.Name, g.ID, g.ApproximateMemberCount, g.ApproximatePresenceCount)

	case "list-channels":
		_ = fs.Parse(os.Args[2:])
		dg := must(discordgo.New("Bot " + loadBotToken()))
		chans := must(dg.GuildChannels(*guildID))
		var cats, root []*discordgo.Channel
		for _, c := range chans {
			if c.Type == discordgo.ChannelTypeGuildCategory {
				cats = append(cats, c)
			} else if c.ParentID == "" {
				root = append(root, c)
			}
		}
		sortChans(cats)
		sortChans(root)
		for _, c := range root {
			fmt.Printf("  #%s (id=%s, pos=%d) %s\n", c.Name, c.ID, c.Position, strings.TrimSpace(c.Topic))
		}
		for _, cat := range cats {
			fmt.Printf("\n[%s] (id=%s, pos=%d)\n", cat.Name, cat.ID, cat.Position)
			var kids []*discordgo.Channel
			for _, c := range chans {
				if c.ParentID == cat.ID {
					kids = append(kids, c)
				}
			}
			sortChans(kids)
			for _, k := range kids {
				fmt.Printf("  #%s (id=%s, pos=%d) %s\n", k.Name, k.ID, k.Position, strings.TrimSpace(k.Topic))
			}
		}

	case "create-channel":
		name := fs.String("name", "", "Channel name")
		chType := fs.String("type", "text", "text|voice|category|news|forum")
		category := fs.String("category", "", "Parent category name or ID")
		topic := fs.String("topic", "", "Channel topic")
		pos := fs.Int("position", -1, "Sort position")
		_ = fs.Parse(os.Args[2:])
		dg := must(discordgo.New("Bot " + loadBotToken()))
		data := discordgo.GuildChannelCreateData{
			Name:  strings.TrimPrefix(strings.TrimSpace(*name), "#"),
			Type:  channelTypeByName[*chType],
			Topic: *topic,
		}
		if *category != "" {
			chans := must(dg.GuildChannels(*guildID))
			data.ParentID = resolveChannel(chans, *category, true).ID
		}
		if *pos >= 0 {
			data.Position = *pos
		}
		ch := must(dg.GuildChannelCreateComplex(*guildID, data))
		fmt.Printf("Created #%s (id=%s)\n", ch.Name, ch.ID)

	case "update-channel":
		chRef := fs.String("channel", "", "Target channel name or ID")
		name := fs.String("name", "", "New channel name")
		category := fs.String("category", "", "New category name or ID")
		topic := fs.String("topic", "\x00", "New channel topic")
		pos := fs.Int("position", -1, "New sort position")
		_ = fs.Parse(os.Args[2:])
		dg := must(discordgo.New("Bot " + loadBotToken()))
		chans := must(dg.GuildChannels(*guildID))
		target := resolveChannel(chans, *chRef, false)
		edit := &discordgo.ChannelEdit{}
		if *name != "" {
			edit.Name = strings.TrimPrefix(strings.TrimSpace(*name), "#")
		}
		if *topic != "\x00" {
			edit.Topic = *topic
		}
		if *category != "" {
			edit.ParentID = resolveChannel(chans, *category, true).ID
		}
		if *pos >= 0 {
			edit.Position = pos
		}
		updated := must(dg.ChannelEditComplex(target.ID, edit))
		fmt.Printf("Updated #%s (id=%s, pos=%d)\n", updated.Name, updated.ID, updated.Position)

	case "post-message":
		chRef := fs.String("channel", "", "Target channel name or ID")
		content := fs.String("content", "", "Message content")
		pin := fs.Bool("pin", false, "Pin message")
		_ = fs.Parse(os.Args[2:])
		dg := must(discordgo.New("Bot " + loadBotToken()))
		chans := must(dg.GuildChannels(*guildID))
		target := resolveChannel(chans, *chRef, false)
		msg := must(dg.ChannelMessageSend(target.ID, *content))
		fmt.Printf("Posted message id=%s in #%s\n", msg.ID, target.Name)
		if *pin {
			if err := dg.ChannelMessagePin(target.ID, msg.ID); err != nil {
				fatalf("pin message: %v", err)
			}
			fmt.Printf("Pinned message id=%s in #%s\n", msg.ID, target.Name)
		}

	case "read-messages":
		chRef := fs.String("channel", "", "Target channel name or ID")
		limit := fs.Int("limit", 25, "Number of recent messages (1-100)")
		_ = fs.Parse(os.Args[2:])
		dg := must(discordgo.New("Bot " + loadBotToken()))
		chans := must(dg.GuildChannels(*guildID))
		target := resolveChannel(chans, *chRef, false)
		msgs := must(dg.ChannelMessages(target.ID, *limit, "", "", ""))
		for i := len(msgs) - 1; i >= 0; i-- {
			m := msgs[i]
			author := "unknown"
			if m.Author != nil {
				author = m.Author.Username
			}
			fmt.Printf("[%s] %s: %s\n", m.Timestamp.Format("2006-01-02 15:04"), author, m.Content)
		}

	case "announce-release":
		tag := fs.String("tag", "", "Release tag (required, e.g. v0.0.22)")
		notesPath := fs.String("notes", "", "Path to release notes Markdown file (required)")
		chRef := fs.String("channel", defaultAnnouncementsChanID, "Announcements channel ID or name")
		repo := fs.String("repo", "kaack/SlapRF", "GitHub owner/repo")
		dryRun := fs.Bool("dry-run", false, "Print formatted Discord announcement without posting")
		_ = fs.Parse(os.Args[2:])
		if strings.TrimSpace(*tag) == "" || strings.TrimSpace(*notesPath) == "" {
			fatalf("-tag and -notes are required")
		}
		rawNotes := must(os.ReadFile(*notesPath))
		formatted := formatReleaseAnnouncement(*tag, string(rawNotes), *repo)
		if *dryRun {
			fmt.Println(formatted)
			return
		}
		dg := must(discordgo.New("Bot " + loadBotToken()))
		chans := must(dg.GuildChannels(*guildID))
		target := resolveChannel(chans, *chRef, false)
		// Avoid posting a duplicate announcement if the exact release tag header is already in the last 10 messages.
		recent, err := dg.ChannelMessages(target.ID, 10, "", "", "")
		if err == nil {
			headerNeedle := fmt.Sprintf("SlapRF %s Released", strings.TrimSpace(*tag))
			for _, m := range recent {
				if strings.Contains(m.Content, headerNeedle) {
					fmt.Printf("Skipping duplicate: #%s already contains %q (message id=%s)\n", target.Name, headerNeedle, m.ID)
					return
				}
			}
		}
		msg := must(dg.ChannelMessageSend(target.ID, formatted))
		fmt.Printf("Posted release %s announcement id=%s in #%s\n", *tag, msg.ID, target.Name)
		if target.Type == discordgo.ChannelTypeGuildNews {
			if _, err := dg.ChannelMessageCrosspost(target.ID, msg.ID); err == nil {
				fmt.Printf("Crossposted announcement id=%s to subscribed servers\n", msg.ID)
			}
		}

	default:
		fatalf("unknown command %q", sub)
	}
}
