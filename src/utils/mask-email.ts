export function maskEmail(email: string): string {
  const separator = email.lastIndexOf("@");
  if (separator <= 0 || separator === email.length - 1) {
    return "***";
  }
  const localPart = email.slice(0, separator);
  const domain = email.slice(separator + 1);
  return `${localPart[0]}***@${domain}`;
}
