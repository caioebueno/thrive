// Thin client for the Meta Graph API.
// TODO: exchangeCodeForToken (OAuth code -> short-lived -> long-lived token)
// TODO: listAdAccounts(token), listPages(token)
// TODO: graph error mapping -> ApiError (expired token -> 401 meta_reconnect)

export function graphUrl(version: string, path: string): string {
  return `https://graph.facebook.com/${version}/${path.replace(/^\//, "")}`;
}

export function facebookLoginUrl(opts: {
  appId: string;
  configId: string;
  redirectUri: string;
  state: string;
  version: string;
}): string {
  const params = new URLSearchParams({
    client_id: opts.appId,
    config_id: opts.configId,
    redirect_uri: opts.redirectUri,
    state: opts.state,
    response_type: "code",
  });
  return `https://www.facebook.com/${opts.version}/dialog/oauth?${params.toString()}`;
}
