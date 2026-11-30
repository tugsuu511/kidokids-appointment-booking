/** Passwords published in this repository's seed and docs. Never acceptable. */
export const knownDefaultPasswords = ["Admin123!", "Manager123!", "Doctor123!", "Receptionist123!", "Nurse123!"] as const;

export const minPasswordLength = 8;

/** Returns an error message, or null when the new password is acceptable. */
export function newPasswordProblem(password: string, context: { username: string; currentPassword?: string }) {
  if (password.length < minPasswordLength) return `Нууц үг дор хаяж ${minPasswordLength} тэмдэгт байна.`;
  if (password.length > 200) return "Нууц үг хэт урт байна.";
  if (!/[A-Za-zА-Яа-яЁёӨөҮү]/.test(password) || !/\d/.test(password)) return "Нууц үгэнд үсэг болон тоо хоёуланг нь оруулна уу.";
  if (password.toLowerCase().includes(context.username.toLowerCase())) return "Нууц үгэнд нэвтрэх нэрээ бүү оруул.";
  if (knownDefaultPasswords.some((known) => known.toLowerCase() === password.toLowerCase())) return "Энэ нууц үг нийтэд ил болсон тул ашиглах боломжгүй.";
  if (context.currentPassword !== undefined && password === context.currentPassword) return "Шинэ нууц үг одоогийнхоос өөр байх ёстой.";
  return null;
}
