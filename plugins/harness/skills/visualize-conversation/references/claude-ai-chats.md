# claude.ai chats: their calls, the history and a process diagram

A claude.ai chat (a share link, or a chat in the owner's own history) keeps its tool calls on claude.ai, not in a local JSONL. Read them in the owner's own Chrome through the `claude-in-chrome` tools: a separate automation profile stops at Cloudflare's security check and holds none of the owner's chats. Proven on 2026-11-26: one shared chat traced to its 32 calls and 15 earlier chats on the same task summarized with about eight `javascript_tool` calls.

## One shared chat

1. `navigate` to `https://claude.ai/share/<id>`, then `get_page_text`: the prompts and replies in order.
2. Every "Used N integrations, loaded tools" line is a collapsed button. `find` those buttons, click each, and read the page text again: the expanded lists name every call in order (Find mails, Read mail attachment, Add vouchers ...), without arguments.
3. For arguments, results and errors use the history API below on the original chat (the share page's "Open original chat" link carries its uuid).

## The owner's history with every call

Run `fetch` in a claude.ai tab with `javascript_tool`; the requests carry the owner's session.

| Request | Gives |
| --- | --- |
| `/api/organizations` | each organization's `uuid` |
| `/api/organizations/<org>/chat_conversations?limit=1000` | `uuid`, `name`, `created_at`, `updated_at` per chat; filter names with a regex for the task (`/invoice\|rechnung\|inbox\|postfach/i`) |
| `/api/organizations/<org>/chat_conversations/<uuid>?tree=True&rendering_mode=messages&render_all_tools=true` | `chat_messages` (sort by `index`): `sender` `human` or `assistant`, `content[]` with `tool_use` blocks (`name`, `input`) and `tool_result` blocks (`is_error`) |

- The tool returns about 1,500 characters at most. Keep the results in a page variable (`window.__sum`) and print them in slices of five chats; strip URLs, ids and query strings from what you print, because a returned text holding them can come back as `[BLOCKED: Cookie/query string data]`.
- A tool name is `mcp__<Connector>__<tool>`, and the connector part changes when the connector is renamed (`Vouchers:find_invoice_mails` in September, `mcp__Vouchers_AI__find_mails` in November). Count by `name.split('__').pop()`, and list the date window arguments (`dateFrom`, `from`, `afterDateTime`) per chat to show which periods were scanned again and again.
- Per chat keep: date, the prompts (first 120 characters each), call count, errors, the collapsed call sequence (`find_mails x3 > read_mail_attachment x2`), and flags for the calls the task should use (views, watermark or last-run calls, the write calls).

## The server's own log

When the MCP server logs every call (a tool-call table with timestamp, tool, arguments, client info, duration, outcome), read it too, read-only. Group the rows into sessions by client info with a 30-minute gap: it adds the scheduled routines and Claude Code runs the chat list lacks. A claude.ai chat can show as `claude-code/<version>-ccs...` there, so the client string alone does not separate chats from Claude Code.

## The diagram

- Lanes per actor: the user, Claude, each connector, and the system the run writes to.
- One row per phase in call order, the phase label with its call count; the counts add up to the run's `tool_use` total.
- The writes that skipped a review in a highlight colour, and the calls the run should have made but never did in a dashed box under the lanes.
- Beside it the history as a table (date, prompt, calls, scan window, which flagged calls were used) and the patterns that recur across chats; publish it as an artifact page.

## Verify

The chat list request returns a non-empty array, and the phase counts of the diagram add up to the number of `tool_use` blocks in the chat's messages.
