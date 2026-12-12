# Norte

**Agents get lost. This is the direction.**

*perder el norte* — to lose your bearings.

---

## The situation

I run a lot of work in parallel. Many projects, many threads, many agents. They coordinate
with each other, they open tools, they spawn sub-agents, and sooner or later most of them
need something from me: a decision, a direction, an opinion, a yes or a no.

Today those requests are scattered. Some sit in a GitHub board of tasks waiting for me. Some
are buried in a thread. Some are a terminal I have to go and read. And the honest problem is
not that I don't have them written down — it's that **nothing brings them to me**, and when
I finally look, I have to reconstruct the context of twenty different things before I can
answer any of them.

So the real bottleneck isn't the agents. It's me: the one thing in the system that everything
waiting has to pass through, and the only part of it that isn't available on demand.

## The idea

One place, always with me, that holds everything waiting on me — questions from agents, and
work being offered to me — where answering takes seconds instead of minutes, and where the
answer gets back to whatever asked.

It should be with me everywhere: on my phone, on the bus, in bed, on a Sunday. It should
accept a voice note the way WhatsApp does, or a few words, or a single tap. And it should
close the loop by itself, so the agent carries on and I never have to remember that I replied
to something.

## How it should feel

This part matters as much as function, so I'll say it plainly:

**It should feel frictionless. It should not feel like a chore.**

It's something I open because I want to, not because a number is going up. Something casual,
that I can dip into for forty seconds and leave without guilt. If it ever feels like a second
job, or like another inbox I am behind on, then it has failed no matter how well it works.

And it should meet me where I am. Some evenings I feel like thinking about UI. Some I feel
like architecture. Some I'm motivated about one specific project and nothing else will do.
I don't always want what's most urgent — I want what I'm in the mood for. A tool that only
shows me obligation will get avoided. A tool that lets me follow my curiosity will get used.

## What it must do

- **Agents can bring things to it.** From any of the tools I use, without me setting up a
  different integration per tool.
- **It reaches me wherever I am**, or it doesn't bother me at all — that choice matters.
- **Answering is cheap.** A voice note, a short reply, or a tap. Never a form.
- **The answer goes back**, so the agent continues and nothing waits on my memory.
- **Everything is organised** by project, by what kind of thinking it needs — architecture,
  design and UI, ideas, code, practical stuff — and by how much it will cost me to deal with.
- **I can choose by mood**, not only by urgency: a project, a kind of thinking, or just
  "something quick".
- **Saying no is cheap and it's remembered.** Not every request deserves my time, and an agent
  that learns that is more useful than one that keeps asking.
- **I can come back to anything.** Nothing is lost by deferring it, and I can pick a thread
  back up later.
- **It links back to where the work lives** — the repo, the GitHub issue or PR, the T3 thread,
  the agent session — so I'm never hunting for context again.

## How agents take part

MCP is the way in, so the same thing works for the tools I actually use: T3 Code, Codex,
Claude Code, OpenCode, and whatever comes next. If it speaks MCP, it can ask.

But asking isn't enough. Agents need the habit of **checking for my answers when they reach a
coordination point** — before planning the next chunk, before spawning another agent, and
every so often during long work. That's something I can give them as a skill, the same way I
already give them working habits. Discipline on their side is what makes this reliable; it
shouldn't depend on waking a process that has already died.

## When it's working

- A question is asked by an agent on one machine, answered by voice on my phone on another,
  and the work carries on. I never touched a keyboard and I never remembered anything.
- I open it on a Sunday with nothing pressing, because I felt like UI work, and clear a few
  things in five minutes without opening a single link.
- I stop being the thing everything sits and waits for.

## What it is not

- Not a project manager, and not an issue tracker. A backlog is a list of work I intend to do.
  This is a list of things waiting on *me*.
- Not a chat app. A message doesn't come back to life and finish the job.
- Not another inbox to feel behind on.
- Not something that runs agents. The agents already run. This is where they check in.

## What already exists

Parts of this exist, which is why it's worth being precise about what's missing.

There are APIs for agents to ask humans for approval, mostly aimed at companies routing
approvals to Slack or email. There are apps that mirror a coding agent's session onto your
phone and let you answer it. There are boards that list work waiting for someone.

None of them is *the place where everything that needs one specific person lands, in a shape
they can answer from the sofa.* They either tie the question to a process that has to stay
alive, or they reduce it to a ticket in a list. Nothing treats the question itself as
something that can wait for me safely, and nothing is designed to be pleasant enough that I
open it on a day off.

## The name

Norte is north, and *perder el norte* is to lose your bearings — which is exactly what happens
when twenty parallel things need you and none of them is louder than another. The compass is
the promise: one glance and I know where I am.
