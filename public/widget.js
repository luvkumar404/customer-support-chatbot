(function () {
  "use strict";
  var script = document.currentScript;
  if (!script) return;
  var key = script.getAttribute("data-key");
  if (!key || !/^[a-f0-9-]{36}$/i.test(key) || location.origin === "null")
    return;
  var appOrigin = new URL(script.src).origin;
  var marker = "relay-widget-" + key;
  if (document.getElementById(marker)) return;
  var storageKey = "relay:widget:" + appOrigin + ":" + key;
  var saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(storageKey) || "{}");
  } catch {}
  if (!saved || typeof saved !== "object") saved = {};
  function persist() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(saved));
    } catch {}
  }
  var root = document.createElement("div");
  root.id = marker;
  var shadow = root.attachShadow({ mode: "open" });
  var style = document.createElement("style");
  style.textContent =
    ":host{all:initial}button{position:fixed;bottom:20px;right:20px;z-index:2147483646;border:0;border-radius:999px;padding:16px 22px;background:#235b49;color:white;font:600 14px Arial,sans-serif;cursor:pointer;box-shadow:0 6px 24px #0003}button:focus-visible{outline:3px solid #fff;outline-offset:3px}iframe{position:fixed;bottom:84px;right:20px;width:min(390px,calc(100vw - 24px));height:min(600px,calc(100dvh - 108px));border:0;border-radius:18px;box-shadow:0 12px 48px #0003;z-index:2147483646;background:white}iframe[hidden]{display:none}";
  var button = document.createElement("button");
  button.type = "button";
  button.textContent = "Chat with support";
  button.setAttribute("aria-label", "Open support chat");
  button.setAttribute("aria-expanded", "false");
  var frame = document.createElement("iframe");
  frame.id = marker + "-frame";
  button.setAttribute("aria-controls", frame.id);
  frame.title = "Support chat";
  frame.hidden = true;
  frame.referrerPolicy = "no-referrer";
  frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms");
  var url = new URL("/widget", appOrigin);
  url.searchParams.set("key", key);
  url.searchParams.set("parentOrigin", location.origin);
  frame.src = url.href;
  shadow.append(style, button, frame);
  (document.body || document.documentElement).appendChild(root);
  function close() {
    frame.hidden = true;
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-label", "Open support chat");
    button.focus();
  }
  button.addEventListener("click", function () {
    if (!frame.hidden) {
      close();
      return;
    }
    frame.hidden = false;
    button.setAttribute("aria-expanded", "true");
    button.setAttribute("aria-label", "Close support chat");
    frame.contentWindow.postMessage(
      { type: "relay:focus", key: key },
      appOrigin,
    );
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && !frame.hidden) close();
  });
  window.addEventListener("message", function (event) {
    if (
      event.origin !== appOrigin ||
      event.source !== frame.contentWindow ||
      !event.data ||
      event.data.key !== key
    )
      return;
    var data = event.data;
    if (data.type === "relay:ready") {
      frame.contentWindow.postMessage(
        {
          type: "relay:init",
          key: key,
          token: typeof saved.token === "string" ? saved.token : undefined,
          conversationId:
            typeof saved.conversationId === "string"
              ? saved.conversationId
              : undefined,
        },
        appOrigin,
      );
    }
    if (
      data.type === "relay:session" &&
      typeof data.token === "string" &&
      data.token.length < 3000
    ) {
      saved.token = data.token;
      persist();
    }
    if (
      data.type === "relay:conversation" &&
      typeof data.conversationId === "string" &&
      data.conversationId.length <= 100
    ) {
      saved.conversationId = data.conversationId;
      persist();
    }
    if (data.type === "relay:reset") {
      saved = {};
      persist();
    }
    if (data.type === "relay:close") close();
    if (data.type === "relay:appearance") {
      if (typeof data.title === "string") {
        button.textContent = data.title.slice(0, 80);
        frame.title = data.title.slice(0, 80) + " chat";
      }
      if (/^#[a-f0-9]{6}$/i.test(data.brandColor))
        button.style.background = data.brandColor;
      var side = data.position === "left" ? "left" : "right";
      [button, frame].forEach(function (element) {
        element.style.left = side === "left" ? "20px" : "auto";
        element.style.right = side === "right" ? "20px" : "auto";
      });
    }
    if (data.type === "relay:resize" && Number.isFinite(data.height))
      frame.style.height =
        "min(" +
        Math.max(320, Math.min(700, Math.round(data.height))) +
        "px, calc(100dvh - 108px))";
  });
})();
