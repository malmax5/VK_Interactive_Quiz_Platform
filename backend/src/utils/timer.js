/**
 * Timer management for quiz questions
 * Handles countdown and notifications
 */
class QuizTimer {
  constructor(duration, onTick, onComplete) {
    this.duration = duration; // in seconds
    this.remaining = duration;
    this.onTick = onTick;
    this.onComplete = onComplete;
    this.intervalId = null;
    this.isRunning = false;
  }

  start() {
    if (this.isRunning) return;
    
    this.isRunning = true;
    this.intervalId = setInterval(() => {
      this.remaining--;
      
      if (this.onTick) {
        this.onTick(this.remaining);
      }

      // Warning at 10 seconds
      if (this.remaining === 10 && this.onTick) {
        this.onTick(this.remaining, 'warning');
      }

      if (this.remaining <= 0) {
        this.stop();
        if (this.onComplete) {
          this.onComplete();
        }
      }
    }, 1000);
  }

  stop() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
    this.isRunning = false;
  }

  pause() {
    this.stop();
  }

  resume() {
    this.start();
  }

  reset() {
    this.stop();
    this.remaining = this.duration;
  }

  getRemaining() {
    return this.remaining;
  }

  isActive() {
    return this.isRunning;
  }
}

export default QuizTimer;
