# Graham long or cash

Prevent the fixed-valuation paper strategy from going to zero because it shorts a rising stock. Use only long positions and cash: the prior close triggers a buy below the existing discount threshold and a sale at or above the estimate; both execute at the next close. Keep costs, valuation, and the API shape unchanged. Do not floor returns or imply that long positions cannot lose money.

**Approaches:** The user chose long-or-cash over keeping shorts with a daily stop. Removing shorts eliminates short-driven wipeouts; a stop can be skipped by a price gap.

Use the existing loopback dashboard and offline CSV fixtures. Do not change saved runs or provider configuration.
