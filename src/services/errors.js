export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const notFound = (m = 'الصفحة مش موجودة.') => new HttpError(404, m);
export const forbidden = (m = 'مالكش صلاحية على الحاجة دي.') => new HttpError(403, m);
export const conflict = (m) => new HttpError(409, m);
export const invalid = (m) => new HttpError(422, m);
