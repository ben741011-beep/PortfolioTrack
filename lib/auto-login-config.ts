export function getAutoLoginCredentials() {
  const email = process.env.PORTFOLIO_AUTO_LOGIN_EMAIL?.trim().toLowerCase();
  const password = process.env.PORTFOLIO_AUTO_LOGIN_PASSWORD;
  return email && password ? { email, password } : null;
}
