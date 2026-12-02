# Owner-approved Dashboard recovery — 2026-12-02

Current Dashboard valuations and Top Holdings now reuse Collection's exact
TCGTracking printing/condition quotes and shared public query cache. JustTCG
remains the historical adapter; missing history is never filled with current
prices. History requests do not block available current portfolio data.

The owner explicitly approved Dashboard Known Cost as the sum of recorded
acquisition components of received, held copies. Missing components remain
unknown in storage and the recorded sum can understate actual expenditure.
Historical acquisition-date FX remains required for currency conversion. Strict
complete acquisition basis, unrealized/realized profit, ROI and frozen sale
basis are unchanged. No live-data migration is included in this change.
