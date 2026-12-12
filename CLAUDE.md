# Working on PaxTwin

1. **Before anything else, read `docs/SNAPSHOT.md`.** It says where the project stands, what was decided, what comes
   next and how releases are made.
2. **Keep the snapshot current.** When you finish a piece of work, update `docs/SNAPSHOT.md` in the same commit:
   - the state line and date;
   - new decisions;
   - priorities, ticking off what is done and adding what you found;
   - anything about where things live.

   A session that changes the code without updating the snapshot isn't finished.
3. **Commits:**
   - Commit or push only when the user asks.
   - Author is `PaxTwin <dev@paxtwin.com>`.
   - End messages with `Co-Authored-By: Claude <model> <noreply@anthropic.com>`. No session links.
   - Never commit secrets or customer data; real airport layouts and data belong in paxtwin/internal.
4. **Tests:** run the suites the change touches, and all of them before a build. On two cores, run the engine and browser
   suites one after the other, not in parallel.
5. **Writing:** the users are airport operations people and a board. Use plain words in the UI, the manual and replies.
