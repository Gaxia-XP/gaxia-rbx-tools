# Engine docs lookup

Load when you need an API's exact name, signature, enum value, limit or requirement, when Studio says "is not a valid member", or when the user names an API you don't know for sure. Never guess a member name: look it up.

## Where the docs are

The Creator Hub serves every docs page as Markdown. Fetch them with WebFetch.

- **Engine reference pages.** The name is PascalCase and exactly the API's name:
  - `https://create.roblox.com/docs/reference/engine/classes/<Class>.md`
  - `https://create.roblox.com/docs/reference/engine/datatypes/<Type>.md`
  - `https://create.roblox.com/docs/reference/engine/enums/<Enum>.md`
  - `https://create.roblox.com/docs/reference/engine/globals/<Global>.md`
  - `https://create.roblox.com/docs/reference/engine/libraries/<Library>.md`
- **Indexes.**
  - `https://create.roblox.com/docs/reference/engine/llms.txt`: every class, datatype, enum, global and library, with a one-line summary.
  - `https://create.roblox.com/docs/llms.txt`: every guide.
  - `https://create.roblox.com/docs/reference/engine/deprecated.md`: deprecated APIs and what replaces them.
  - `https://create.roblox.com/docs/cloud/llms.txt`: Open Cloud.
- **Guides** (avatars, rigs, character specs, controllers, monetization, analytics): `https://create.roblox.com/docs/<path>.md`. When a reference page links to a guide for its requirements, fetch that guide too.

## How to look something up

1. **You know the class.** Fetch its page and ask WebFetch for the one member you need (signature, parameters, return, security level, notes). Members inherited from a base class are on the base class's page, e.g. `Anchored` is on `BasePart`, not `Part`.
2. **You don't know the class.** The engine index lists classes, not members. Search it for the domain word (input, streaming, analytics), pick the likely class, then fetch that page.
3. **A how-to or a requirement.** Search the guide index for the topic, then fetch the guide.
4. **Something looks old or Studio warns it's deprecated.** Check `deprecated.md` for the replacement before writing it.
5. **Check before relying on it.**
   - Is it server-only or client-only?
   - Does it yield?
   - Its security level (plugin- or Roblox-only members fail from game scripts and may fail from `script run`).
   - Is it marked beta or "Simulation Access"?

## Rules

- Fetch URLs that end in `.md` or are an `llms.txt` index. HTML pages waste context.
- Ask WebFetch a narrow question per page ("the signature and notes for `GetPartBoundsInRadius`") instead of the whole page.
- When the page and Studio disagree, Studio wins. Confirm a member exists with a one-line `script run` (`return typeof(Instance.new("Part").CanQuery)`) before building on it, and say which you checked.
- Cite the page you used when a choice depends on it.
