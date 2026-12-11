export const DEFAULT_AUTO_LOGIN_EMAIL = "js@gmail.com";

export function getAutoLoginCredentials() {
  const password = process.env.PORTFOLIO_AUTO_LOGIN_PASSWORD;
  return password
    ? { email: DEFAULT_AUTO_LOGIN_EMAIL, password }
    : null;
}
