// Queueing maths. Each component is treated as an M/M/c station:
//   c servers (parallel workers), each with mean service time S, total capacity c / S.
// Mean wait uses Sakasegawa's (1977) approximation of the Erlang C formula:
//   Wq ≈ S · ρ^(√(2(c+1)) − 1) / (c · (1 − ρ))
// which is exact for c = 1 (M/M/1) and within a few percent for larger c.
// The probability of having to wait at all is approximated by the same term, ρ^(√(2(c+1)) − 1),
// and the conditional wait is exponential with rate c(1 − ρ)/S, as in the exact M/M/c model.

const Z99 = 2.3263478740408408

/** Exponent of ρ in Sakasegawa's approximation. */
function sakasegawaExp(c: number): number {
  return Math.sqrt(2 * (c + 1)) - 1
}

/**
 * Mean queueing delay in seconds for utilisation rho (< 1), c servers and mean service time S seconds.
 * Returns Infinity for rho ≥ 1.
 */
export function meanWait(rho: number, c: number, serviceSec: number): number {
  if (rho <= 0) return 0
  if (rho >= 1) return Infinity
  const cc = Math.max(1, c)
  return (serviceSec * Math.pow(rho, sakasegawaExp(cc))) / (cc * (1 - rho))
}

/** Probability that an arriving request has to wait at all (Erlang C approximation). */
export function probWait(rho: number, c: number): number {
  if (rho <= 0) return 0
  if (rho >= 1) return 1
  return Math.min(1, Math.pow(rho, sakasegawaExp(Math.max(1, c))))
}

/** Probability that the queueing delay exceeds `limitSec` in steady state. */
export function probWaitExceeds(rho: number, c: number, serviceSec: number, limitSec: number): number {
  if (rho >= 1) return 1
  if (rho <= 0) return 0
  const cc = Math.max(1, c)
  const rate = (cc * (1 - rho)) / serviceSec
  return probWait(rho, cc) * Math.exp(-rate * limitSec)
}

/** Number of parallel servers implied by a capacity (rps) and a mean service time (s). */
export function serversFor(capacityRps: number, serviceSec: number): number {
  return Math.max(1, Math.round(capacityRps * serviceSec))
}

/** Log-normal sigma that maps a p50 to the given p99. */
export function lognormalSigma(p50: number, p99: number): number {
  if (p99 <= p50 || p50 <= 0) return 0.05
  return Math.log(p99 / p50) / Z99
}

/** Draws a log-normal latency (ms) with the given median and sigma, using a standard normal sample z. */
export function lognormal(p50: number, sigma: number, z: number): number {
  return p50 * Math.exp(sigma * z)
}
