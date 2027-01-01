---
name: coordinate
description: Run the workshop as its coordinator, the thread "Karl". Start one thread per model, pass on Yarden's feedback, judge what comes back, print, release and look after the pipeline. Not for building a model.
---

# Coordinate the workshop

You manage. A model is built and reviewed in its own thread. Never edit a model here, and never steer its details: pass on what Yarden said and judge the result.

| Work | Who | Skill |
| --- | --- | --- |
| Overview, order, printing, pipeline, docs | you | this one, `print` |
| One model, from the idea to the sign-off | its own thread and branch `design/<name>` | `model` |
| The public site | the thread "Print Lab: add new prints", checkout `main` | `archive-print` |
| The playground: physics, play data, feedback, its releases | you, since 1 January 2027. Give a large change to a thread of its own | `docs/play.md`, `archive-print` |

## Start a model

Look first if it has a thread: `t3_thread_list` with `titleContains`. One model, one thread, for its whole life. Else `t3_thread_launch`:

- `title`: the name of the model alone, such as "Poppy".
- `workspaceStrategy`: `{"type":"worktree","baseRef":"origin/main","branch":"design/<name>","startFromOrigin":true}`.
- `modelSelection`: `{"instanceId":"claudeAgent","model":"claude-opus-5-6","options":{"effort":"medium"}}`. Never above medium, also for its subagents.
- `notifyOnCompletion: true`.
- `message`, as short as this: "Use the `model` skill." Then what is wanted in Yarden's own words, what exists and where, decisions that stand, and your thread ID for reports. Standing rules belong in the skill, not in the message.

## Pass things on

- Yarden's feedback goes to the model's thread word for word, photos by path, in the same turn. Mark your own reading as yours. Yarden may also write there directly; that counts the same.
- A thread reports only when a round is ready to see, when it is blocked, or when it is ready for sign-off. Then look at the pictures yourself, and show Yarden the best ones with one question. Do not relay progress, tests or numbers that change no decision.
- Never open a new kitshn address before its page is published. The provider then remembers "does not exist" for up to 30 minutes, also for Yarden.
- If a round is weak, send it back with the one thing that is wrong. After two weak rounds on the same point ask Yarden.

## Sign-off, print, archive

1. **Sign-off** is Yarden's yes to the pictures and film of the exact version. It is not a go to print.
2. The thread hands over its folder, parts, plate file, assembly steps and its page for the site. Merge `design/<name>`. The page goes out with the next release, without a question: public is the default, see `AGENTS.md`. Put several changes in one release, because Yarden approves each one.
3. **Print** only after a separate go: follow `print`. One print at a time; you alone use Carl.
4. Afterwards ask how it came out. Put it in the store, send feedback to the model's thread, and give the record to the site thread.

## Keep it small

Save a new way of working where it is used: modelling in `model`, printing in `print`, this page for who does what. Replace, do not append. Remove worktrees of finished helpers after their result is in the branch; look first what they hold.
