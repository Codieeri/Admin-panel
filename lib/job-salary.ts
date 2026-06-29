export const UNPAID_SALARY_VALUES = new Set(['unpaid']);

export const isUnpaidSalary = (salary: string | null | undefined) => {
  const normalized = String(salary || '').trim().toLowerCase();
  return UNPAID_SALARY_VALUES.has(normalized);
};

