/* Regression tests for Negative-tab account classification.
 * Run: node test-negative-classification.js
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const script = fs.readFileSync(path.join(__dirname, 'crc-scanner.js'), 'utf8');

function section(start, end) {
    const a = script.indexOf(start);
    const b = script.indexOf(end, a);
    assert(a >= 0 && b > a, 'Missing source section: ' + start);
    return script.slice(a, b);
}
const bureauConfig = section('    const CRC_BUREAUS = [', '    function getBureauPriorityOrder');
const agencies = section('    const COLLECTION_AGENCIES = [', '    // ========================================\n    // CSS STYLES');
const agencyLogic = section('    function isKnownCollectionAgency(name) {', '    // ========================================\n    // NAME NORMALIZATION');
const normalizer = section('    function normalizeAccountName(name) {', '    function namesMatch(a, b) {');
const classifier = section('    function readCrcCellValue(cell) {', '    function getCollectionVerificationWarning');
const warning = section('    function getCollectionVerificationWarning', '    // Capture all populated row values');
const api = new Function(bureauConfig + agencies + normalizer + agencyLogic + classifier + warning +
    '\nreturn { classifyNegativeAccountType, getCollectionVerificationWarning };')();

function classify(creditor, fields, bureaus = ['experian']) {
    return api.classifyNegativeAccountType(creditor, fields, bureaus);
}
const openCollectionLabels = {
    exp: {
        'Account Rating': 'COLLECTION',
        'Account Status': 'OPEN',
        'Payment Status': 'COLLECTION',
        'Account Type': 'REVOLVING'
    }
};
assert.equal(classify('CAPITAL ONE', openCollectionLabels), 'CHARGE OFF',
    'An OPEN account with generic COLLECTION wording from a non-agency creditor is CHARGE OFF');
assert.equal(classify('CAPITAL ONE', {
    exp: { ...openCollectionLabels.exp, 'Creditor Remarks': 'ACCOUNT CLOSED, CHARGED OFF ACCOUNT' }
}), 'CHARGE OFF', 'Explicit charge-off wording must still take precedence');
assert.equal(classify('Original Bank', {
    exp: { 'Account Type': 'Collection Account', 'Account Status': 'CLOSED', 'Original Creditor': 'ORIGINAL BANK' }
}), 'COLLECTION', 'Collection wording with Original Creditor details is COLLECTION');
assert.equal(classify('Original Bank', { exp: { 'Account Rating': 'COLLECTION', 'Original Creditor Name': 'ORIGINAL BANK' } }), 'CHARGE OFF', 'Original Creditor wording outside Comments/Remarks is not collection evidence');
assert.equal(classify('Original Bank', { exp: { 'Account Type': 'Collection Account', 'Original Creditor': '' } }), 'CHARGE OFF', 'An Original Creditor row outside Comments/Remarks is not collection evidence');
assert.equal(classify('Original Bank', { exp: { 'Original Creditor': 'ORIGINAL BANK' } }), '', 'An Original Creditor row outside Comments/Remarks does not independently classify the account');
assert.equal(classify('Original Bank', { exp: { 'Account Rating': 'COLLECTION', 'Comments': 'Original Creditor: ORIGINAL BANK', 'Creditor Remarks': 'CHARGED OFF ACCOUNT' } }), 'COLLECTION', 'Original Creditor in Comments/Remarks is collection evidence');
assert.equal(classify('Original Bank', { exp: { 'Account TypeCollectionAccount StatusClosed': '' } }), 'CHARGE OFF', 'Glued table label collection evidence is detected');
assert.equal(api.getCollectionVerificationWarning('Original Bank', 'COLLECTION'), '⚠ VERIFY COLLECTION ACCT', 'Unrecognized collection creditors receive a verification warning');
assert.equal(api.getCollectionVerificationWarning('MIDLAND CREDIT', 'COLLECTION'), '', 'Known collection agencies do not receive a false warning');
assert.equal(classify('MIDLAND CREDIT', {
    exp: { 'Account Status': 'OPEN', 'Payment Status': 'CURRENT' }
}), 'COLLECTION', 'Known collection agencies remain COLLECTION');
assert.equal(classify('Original Bank', {
    exp: { 'Account Status': 'CLOSED' }
}), 'CLOSED LP', 'Closed without collection evidence remains CLOSED LP');
assert.equal(classify('Original Bank', {
    exp: { 'Account Type': 'Collection Account' }
}), 'CHARGE OFF', 'Collection wording without Original Creditor details is CHARGE OFF');
assert.equal(classify('Original Bank', { exp: { 'Creditor Remarks': 'PLACED FOR COLLECTION' } }), 'COLLECTION', 'Placed for collection in Creditor Remarks is COLLECTION');
assert.equal(classify('Original Bank', { exp: { 'Comments': 'Collection account' } }), 'COLLECTION', 'Collection account in Comments is COLLECTION');
assert.equal(classify('Original Bank', { exp: { 'Creditor Remarks': 'ACCOUNT REFERRED TO COLLECTIONS' } }), 'COLLECTION', 'Referral to collections in Creditor Remarks is COLLECTION');
assert.equal(classify('Original Bank', { exp: { 'Creditor Remarks': 'CHARGED OFF ACCOUNT' } }), 'CHARGE OFF', 'Explicit charge-off in Creditor Remarks remains CHARGE OFF');
assert.equal(classify('Original Bank', { exp: { 'Account Type': 'Collection Account', 'Account Status': 'COLLECTION' } }), 'CHARGE OFF', 'Account Type and Account Status alone do not establish COLLECTION');
assert.equal(classify('Original Bank', { exp: { 'Creditor Remarks': 'OTHER COLLECTION AGENCIES' } }), 'CHARGE OFF', 'Incidental collection wording is not sufficient collection evidence');
assert.equal(classify('Original Bank', { exp: { 'Account Status': 'OPEN' } }), 'OPEN LP');
assert.equal(classify('Original Bank', { exp: { 'Account Status': 'CLOSED' } }), 'CLOSED LP');
assert.equal(classify('Original Bank', { exp: { 'Account Status': 'OPEN', 'Creditor Remarks': 'CHAPTER 7 BANKRUPTCY' } }), 'INCLUDED IN BANKRUPTCY');
assert.equal(classify('Original Bank', { exp: { 'Account Status': 'CLOSED', 'Creditor Remarks': 'REPOSSESSED' } }), 'Repossessed');
assert.equal(classify('Original Bank', { exp: { 'Account Status': 'OPEN', 'Creditor Remarks': 'TRANSFERRED' } }), 'Transferred');
assert.equal(classify('Original Bank', {
    exp: { 'Account Status': 'OPEN' },
    equ: { 'Account Type': 'Collection', 'Account Status': 'CLOSED' }
}, ['experian']), 'OPEN LP', 'Evidence from a non-negative bureau must not override the negative bureau');
assert.equal(classify('Original Bank', {
    exp: { 'Account Status': 'OPEN' },
    tu: { 'Account Status': 'CLOSED' }
}, ['experian', 'transunion']), 'OPEN LP (EX) / CLOSED LP (TU)',
    'Conflicting bureau statuses must remain separately visible');
assert(!/tubolHistory|TUBOL_HISTORY|report.history|history.directory/i.test(script), 'All CRC client report-history code must be removed');
console.log('PASS: production bureau mapping, Original Creditor rules, charge-off, bankruptcy, repossession, transfer, agency, bureau isolation, and history removal');
