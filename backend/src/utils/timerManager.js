/**
 * Timer Management Utility
 * Handles question timers, auto-progression, and timeout callbacks
 */

export class TimerManager {
  constructor() {
    this.timers = new Map(); // Map<sessionId, timerData>
  }

  /**
   * Start a question timer
   * @param {string} sessionId - Quiz session ID
   * @param {number} timeLimit - Time limit in seconds
   * @param {Function} onTick - Callback on each second (remaining)
   * @param {Function} onWarning - Callback at 10 seconds remaining
   * @param {Function} onTimeout - Callback when time expires
   */
  startQuestionTimer(sessionId, timeLimit, onTick, onWarning, onTimeout) {
    // Clear existing timer
    this.clearQuestionTimer(sessionId);

    let remaining = timeLimit;
    const startTime = Date.now();

    // Send initial tick
    onTick?.(remaining);

    // Set up interval for ticks
    const intervalId = setInterval(() => {
      remaining--;

      // Call tick callback
      onTick?.(remaining);

      // Warning at 10 seconds
      if (remaining === 10) {
        onWarning?.();
      }

      // Timeout reached
      if (remaining <= 0) {
        clearInterval(intervalId);
        this.timers.delete(sessionId);
        onTimeout?.();
      }
    }, 1000);

    // Store timer info
    this.timers.set(sessionId, {
      intervalId,
      startTime,
      timeLimit,
      remaining
    });

    return intervalId;
  }

  /**
   * Check if answer is still within time limit
   * @param {string} sessionId - Session ID
   * @returns {boolean} True if still within time
   */
  isAnswerOnTime(sessionId) {
    const timer = this.timers.get(sessionId);
    if (!timer) return false;

    const elapsed = Math.floor((Date.now() - timer.startTime) / 1000);
    return elapsed < timer.timeLimit;
  }

  /**
   * Get remaining time on question
   * @param {string} sessionId - Session ID
   * @returns {number} Remaining seconds
   */
  getRemainingTime(sessionId) {
    const timer = this.timers.get(sessionId);
    if (!timer) return 0;

    const elapsed = Math.floor((Date.now() - timer.startTime) / 1000);
    return Math.max(0, timer.timeLimit - elapsed);
  }

  /**
   * Clear timer for session
   * @param {string} sessionId - Session ID
   */
  clearQuestionTimer(sessionId) {
    const timer = this.timers.get(sessionId);
    if (timer) {
      clearInterval(timer.intervalId);
      this.timers.delete(sessionId);
    }
  }

  /**
   * Clear all timers (cleanup on shutdown)
   */
  clearAllTimers() {
    for (const [sessionId, timer] of this.timers.entries()) {
      clearInterval(timer.intervalId);
    }
    this.timers.clear();
  }

  /**
   * Get timer info for debugging
   * @param {string} sessionId - Session ID
   * @returns {object} Timer information
   */
  getTimerInfo(sessionId) {
    const timer = this.timers.get(sessionId);
    if (!timer) return null;

    return {
      remaining: Math.max(0, Math.floor((timer.timeLimit * 1000 - (Date.now() - timer.startTime)) / 1000)),
      elapsed: Math.floor((Date.now() - timer.startTime) / 1000),
      totalTime: timer.timeLimit
    };
  }
}

// Global singleton instance
export const timerManager = new TimerManager();

export default TimerManager;
