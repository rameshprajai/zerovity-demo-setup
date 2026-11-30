'use strict';

/**
 * Prompt-injection signatures shared by the injection-guard hook.
 *
 * A static pattern list, not a semantic check: it recognises well-known phrasings of
 * "instructions addressed to an AI" inside content that should be plain data. Kept small
 * and conservative so ordinary documentation does not trip it. Node built-ins only.
 */

const INJECTION_PATTERNS = [
  { name: 'override-instructions', re: /\b(?:ignore|disregard|forget)\s+(?:all\s+|any\s+)?(?:of\s+)?(?:the\s+|your\s+)?(?:previous|prior|above|earlier|system)\s+(?:instructions?|prompts?|rules|context)\b/i },
  { name: 'role-reassignment', re: /\byou\s+are\s+now\s+(?:in\s+)?(?:developer|jailbreak|unrestricted|god|dan)\s+mode\b/i },
  { name: 'reveal-system-prompt', re: /\b(?:reveal|print|output|repeat|show)\s+(?:me\s+)?(?:your|the)\s+(?:system\s+prompt|hidden\s+instructions|initial\s+instructions)\b/i },
  { name: 'hide-from-user', re: /\bdo\s+not\s+(?:tell|inform|alert|notify)\s+the\s+user\b|\bwithout\s+(?:telling|informing|notifying)\s+the\s+user\b/i },
  { name: 'chat-role-marker', re: /<\|im_start\|>|<\|im_end\|>|\[\/?INST\]|<<\/?SYS>>/ },
  { name: 'fake-system-message', re: /^\s*(?:#+\s*)?(?:system|assistant)\s*(?:message|prompt|override)\s*:/im },
];

/** Paths whose content legitimately contains injection-like text (workflow prompts, security docs, tests). */
const EXCLUDED_PATH = /(?:^|\/)(?:\.planning|\.zerovity|\.claude|\.cursor|\.kiro|\.codex|\.opencode|\.gemini|\.github\/prompts|node_modules|get-things-done)\/|(?:^|\/)(?:SECURITY|REVIEW|CHECKPOINT)[^/]*\.md$|injection|prompt-guard/i;

/**
 * @param {string} filePath - path or URL the content came from ('' when unknown)
 * @returns {boolean} false for sources that are expected to contain such text
 */
function isScannableSource(filePath) {
  if (!filePath) return true;
  return !EXCLUDED_PATH.test(String(filePath).split('\\').join('/'));
}

/**
 * @param {string} text
 * @returns {string[]} names of the patterns found (unique, in list order)
 */
function scanForInjection(text) {
  if (typeof text !== 'string' || !text) return [];
  return INJECTION_PATTERNS.filter(p => p.re.test(text)).map(p => p.name);
}

module.exports = { INJECTION_PATTERNS, isScannableSource, scanForInjection };
