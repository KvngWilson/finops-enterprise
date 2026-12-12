import { fields, str, fail } from '../domain.js';
export const profileFields = ['legalAddress', 'website', 'contactName'];
export function optionalText(value, key, max = 200) {
  if (value === undefined) return undefined;
  if (value === '') return '';
  return str(value, key, max);
}
export function clientProfile(body) {
  const profile = {};
  for (const key of profileFields) {
    const value = optionalText(body[key], key);
    if (value !== undefined) profile[key] = value;
  }
  return profile;
}
export function accountSettings(body) {
  fields(body, ['nickname']);
  if (body.nickname === undefined) fail(400, 'VALIDATION', 'Account nickname must be provided (empty text clears it)');
  return { nickname: optionalText(body.nickname, 'nickname', 80) };
}
