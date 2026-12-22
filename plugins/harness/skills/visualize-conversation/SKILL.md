---
name: visualize-conversation
description: >-
  Generate a Mermaid sequence diagram from a Claude Code conversation session, showing user prompts,
  tool calls, and sub-agent activity, or trace a claude.ai chat (a share link or the owner's chat
  history) to its tool calls and draw its process diagram. Use when reviewing a session, generating a
  visual summary of what happened, or sharing conversation flow documentation, or build a showcase
  artifact of what a session or skill produced. Triggers on "examine this claude.ai conversation",
  "claude.ai/share link", "all calls used for this task", "historic similar chats", "process diagram
  of the chat", "comic chat artifact of the session", "showcase what the skill does", "session recap
  artifact".
---

# Visualize Conversation Skill

Generate a Mermaid sequence diagram from Claude Code session data, showing user prompts, tool calls, and agent activity.

## How It Works

Claude Code does not produce structured session JSON automatically. Use this skill when you have a session log, conversation export, or `.conversation/data` artifacts (from a tool that captures session state) and want to render a Mermaid diagram from them.

## Workflow

### When session data exists

If `.conversation/data/` contains session files (from a hook or capture tool):

```powershell
cd .conversation
node ./scripts/visualize.js --session <id>
node ./scripts/visualize.js --list
```

Output is written to `.conversation/conversations/conv-{id}.md` as a Mermaid sequence diagram.

### When no session data exists

Construct the diagram manually from the conversation context:

1. Identify the main steps: user prompt, tool calls, agent dispatches, results
2. Write a `sequenceDiagram` block grouping these events chronologically
3. Include tool names, agent names, and key outputs as labels

Example structure:

```mermaid
sequenceDiagram
    participant U as User
    participant C as Claude Code
    participant T as Tool

    U->>C: describe task
    C->>T: Read(file.md)
    T-->>C: file contents
    C->>T: Edit(file.md)
    T-->>C: success
    C-->>U: task complete
```

### When the conversation is a claude.ai chat

| You arrive with | Read |
|---|---|
| Which tool calls did this claude.ai chat (or share link) make, and how did earlier chats on the same task run? | [`references/claude-ai-chats.md`](references/claude-ai-chats.md) |

### When the result is a showcase page for other people

| You arrive with | Read |
|---|---|
| How do I present what this session or skill produced as a page others will look at? | [`references/session-showcase.md`](references/session-showcase.md) |

## Delete Session Data

```powershell
cd .conversation
node ./scripts/visualize.js --delete --session <id>
node ./scripts/visualize.js --delete --session all
```

## Output Format

Each generated `conv-{sessionId}.md` contains:

- Session metadata (start/end time)
- Mermaid sequence diagram
- Tool execution metrics table

## When To Use

- After a complex session to produce shareable documentation
- To review what tools were called and in what order
- To identify bottlenecks or redundant calls in a session
