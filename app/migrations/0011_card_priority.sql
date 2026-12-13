-- Card priority (#59): 'high', 'normal' or 'low'. Agents set it; Miguel can change it in one tap.
-- No CHECK on purpose: the levels live in one constant (PRIORITIES in shared/model.ts), so a fourth is a one-line change.
ALTER TABLE cards ADD COLUMN priority TEXT NOT NULL DEFAULT 'normal';
