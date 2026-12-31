export const fullUrl = (typed: string) => {
  const url = typed.trim();
  return /^[a-z][a-z\d+.-]*:/i.test(url) ? url : `https://${url}`;
};
