import { initBotId } from "botid/client/core";

// BotID checks every AI route before it runs.
initBotId({
  protect: [
    { path: "/api/collide", method: "POST" },
    { path: "/api/expand", method: "POST" },
    { path: "/api/shuffle", method: "POST" },
    { path: "/api/strength", method: "POST" },
    { path: "/api/tagstrength", method: "POST" },
  ],
});
