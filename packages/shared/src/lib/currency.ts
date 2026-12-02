const IDR_FORMATTER = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
})

/**
 * Format currency
 * @param value - Currency value
 * @returns Formatted currency string
 */
export const formatCurrency = (value: string) => {
  return IDR_FORMATTER.format(Number(value))
}
