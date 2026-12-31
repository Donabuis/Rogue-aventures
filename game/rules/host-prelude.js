// Browser globals the rule modules expect, for hosts that are not a browser.
// Evaluated once by the native host before any module is imported. Node and browsers
// already provide all of these, so this file is not used there.
(function (g) {
  if (typeof g.URL !== "function") {
    // Enough of the URL standard for the rule modules: they validate charter reference links
    // (protocol, credentials, length) and keep the normalised href.
    const escapeIn = (text, keep) => {
      let out = "";
      for (const ch of text) {
        const c = ch.codePointAt(0);
        out += c <= 0x20 || c >= 0x7f || keep.includes(ch) ? encodeURIComponent(ch) : ch;
      }
      return out;
    };
    g.URL = class URL {
      constructor(input) {
        const m = /^([A-Za-z][A-Za-z0-9+.-]*):\/\/(?:([^:@/?#]*)(?::([^@/?#]*))?@)?([^/?#:]*)(?::(\d*))?([^?#]*)(\?[^#]*)?(#[\s\S]*)?$/.exec(String(input).trim());
        if (!m || !m[4]) throw new TypeError("Invalid URL");
        this.protocol = m[1].toLowerCase() + ":";
        this.username = m[2] || "";
        this.password = m[3] || "";
        this.hostname = m[4].toLowerCase();
        const standard = { "http:": "80", "https:": "443" }[this.protocol];
        this.port = m[5] && m[5] !== standard ? m[5] : "";
        this.host = this.hostname + (this.port ? ":" + this.port : "");
        this.pathname = escapeIn(m[6] || "/", '"<>`{}');
        this.search = m[7] && m[7].length > 1 ? escapeIn(m[7], "\"<>'") : "";
        this.hash = m[8] && m[8].length > 1 ? escapeIn(m[8], '"<>`') : "";
        this.origin = this.protocol + "//" + this.host;
        const login = this.username ? this.username + (this.password ? ":" + this.password : "") + "@" : "";
        this.href = this.protocol + "//" + login + this.host + this.pathname + this.search + this.hash;
      }
      toString() {
        return this.href;
      }
    };
  }
  if (typeof g.performance !== "object") g.performance = { now: () => Date.now() };
})(globalThis);
