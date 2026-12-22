const deductionRepo = require('../../repositories/smsBillingDeduction.repository');

/**
 * @param {{ startMs: number, endMs: number }} bounds
 */
async function buildSmsWalletMetrics(bounds) {
  const billableSmsCount = await deductionRepo.countBillableInWindow(bounds);
  const estimatedSpendPaise = await deductionRepo.sumCostInWindow(bounds);
  return { billableSmsCount, estimatedSpendPaise };
}

module.exports = {
  buildSmsWalletMetrics,
};