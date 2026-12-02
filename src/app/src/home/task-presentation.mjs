export const TASK_PAGE_SIZE = 8;

export function taskDate(value, now = new Date()) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return '时间未知';
  const clock = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  const sameDay = date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth() && date.getDate() === now.getDate();
  return sameDay ? `今天 ${clock}` : `${date.getFullYear() === now.getFullYear() ? '' : date.getFullYear() + '-'}${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${clock}`;
}

export function taskStatus(status, kind) {
  if (kind === 'future' || status === 'future') return { text: '较新版本', tone: 'warning' };
  if (kind === 'corrupt' || status === 'corrupt') return { text: '记录损坏', tone: 'error' };
  if (kind === 'conflict' || status === 'conflict') return { text: '任务冲突', tone: 'error' };
  if (status === 'completed') return null;
  return ({
    failed: { text: '生成失败', tone: 'error' },
    cancelled: { text: '已取消', tone: 'warning' },
    interrupted: { text: '已中断', tone: 'warning' },
    running: { text: '生成中', tone: 'info' },
  })[status] || { text: '状态未知', tone: 'warning' };
}

export function pageEntries(current, total) {
  if (total <= 5) return Array.from({ length: total }, (_, index) => index + 1);
  const start = Math.max(1, Math.min(current - 1, total - 3));
  const numbers = [...new Set([1, start, start + 1, start + 2].filter(n => n >= 1 && n < total))].sort((a, b) => a - b);
  const result = [];
  for (const number of numbers) {
    if (number > (result.at(-1) || 0) + 1) result.push(`gap-${number}`);
    result.push(number);
  }
  if (numbers.at(-1) < total - 1) result.push('gap-last');
  // The final-page control represents the last page without inventing page numbers.
  if (current === total) result.push(total);
  return result;
}
