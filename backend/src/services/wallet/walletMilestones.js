const { comparePaise } = require('../../utils/moneyPaise');

/** Orange warning milestones (₹25, ₹20, ₹15) in paise. */
const WARNING_MILESTONES_PAISE = Object.freeze([2500, 2000, 1500]);

const MILESTONE_STEP_PAISE = 500;

/**
 * Milestones crossed downward between two estimates (highest first).
 * @param {number} previousEstimatePaise
 * @param {number} newEstimatePaise
 * @returns {number[]}
 */
function listCrossedWarningMilestones(previousEstimatePaise, newEstimatePaise) {
  const prev = Math.trunc(previousEstimatePaise);
  const next = Math.trunc(newEstimatePaise);
  const crossed = [];
  for (const milestone of WARNING_MILESTONES_PAISE) {
    if (prev > milestone && next <= milestone) {
      crossed.push(milestone);
    }
  }
  return crossed;
}

/**
 * @param {number} balancePaise
 * @param {number} milestonePaise
 */
function isVerifiedAtOrBelowMilestone(balancePaise, milestonePaise) {
  return comparePaise(balancePaise, milestonePaise) <= 0;
}

/**
 * @param {number} balancePaise
 * @param {number} criticalThresholdPaise
 */
function isVerifiedCritical(balancePaise, criticalThresholdPaise) {
  return comparePaise(balancePaise, criticalThresholdPaise) <= 0;
}

/**
 * @param {number} balancePaise
 * @param {number} warningEntryPaise — top milestone (₹25)
 */
function isRecoveredAboveWarning(balancePaise, warningEntryPaise = WARNING_MILESTONES_PAISE[0]) {
  return comparePaise(balancePaise, warningEntryPaise) >= 0;
}

module.exports = {
  WARNING_MILESTONES_PAISE,
  MILESTONE_STEP_PAISE,
  listCrossedWarningMilestones,
  isVerifiedAtOrBelowMilestone,
  isVerifiedCritical,
  isRecoveredAboveWarning,
};