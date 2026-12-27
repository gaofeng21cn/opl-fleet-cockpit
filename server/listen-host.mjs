const IPV6_DISABLED_CODES = new Set([
  "EAFNOSUPPORT",
  "EADDRNOTAVAIL",
  "EPROTONOSUPPORT",
  "EINVAL",
]);

export function formatListenOrigin(host, port) {
  const trimmed = String(host || "").trim();
  const bracketed = trimmed.includes(":") && !trimmed.startsWith("[")
    ? `[${trimmed}]`
    : (trimmed || "0.0.0.0");
  return `http://${bracketed}:${port}`;
}

export function listenHttpServer(server, { port, host = "" } = {}) {
  const configuredHost = String(host || "").trim();
  if (configuredHost) {
    return listenOnce(server, { port, host: configuredHost });
  }
  return listenOnce(server, { port, host: "::", ipv6Only: false }).catch((error) => {
    if (!IPV6_DISABLED_CODES.has(error?.code)) {
      throw error;
    }
    return listenOnce(server, { port, host: "0.0.0.0" });
  });
}

function listenOnce(server, options) {
  return new Promise((resolve, reject) => {
    const onError = (error) => {
      cleanup();
      reject(error);
    };
    const onListening = () => {
      cleanup();
      const addr = typeof server.address === "function" ? server.address() : null;
      const actualPort = typeof addr === "object" && addr ? addr.port : options.port;
      const actualHost = typeof addr === "object" && addr ? addr.address : options.host;
      resolve({ host: actualHost, port: actualPort });
    };
    const cleanup = () => {
      server.removeListener("error", onError);
      server.removeListener("listening", onListening);
    };

    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(options);
  });
}
