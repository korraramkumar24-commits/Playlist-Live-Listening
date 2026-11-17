export const formatTime = (milliseconds = 0) => {
  const seconds = Math.max(0, Math.floor(Number(milliseconds) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

export const formatCount = (value = 0) => new Intl.NumberFormat().format(Number(value) || 0);
export const formatCurrency = (paise = 0, currency = 'INR') =>
  new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(
    (Number(paise) || 0) / 100
  );

export const getInitials = (name = 'Listener') =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();

export const pickEntity = (value, key) => value?.[key] ?? value;
