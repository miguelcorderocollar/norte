-- Card kinds: Code folds into Architecture, Practical becomes "only_you".
UPDATE cards SET kind = 'architecture' WHERE kind = 'code';
UPDATE cards SET kind = 'only_you' WHERE kind = 'practical'
