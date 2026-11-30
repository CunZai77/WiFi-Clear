package cn.wificlear.app;

/** A stable, real, upward horizontal plane is required; this class never creates a pose. */
final class SurveyCalibration {
    private Object plane;
    private long first = -1, previous = -1, lastFrame;
    private int frames;
    synchronized void reset() { plane = null; first = previous = -1; lastFrame = 0; frames = 0; }
    synchronized boolean update(long now, long frame, boolean tracking, Object candidate) {
        if (!tracking || candidate == null || now < 0 || frame <= 0) { reset(); return false; }
        if (frame <= lastFrame) return false;
        if (first < 0 || !candidate.equals(plane) || now < previous || now - previous > 500) {
            plane = candidate; first = now; frames = 0;
        }
        previous = now; lastFrame = frame; frames++;
        return now - first >= 700 && frames >= 6;
    }
    synchronized int progress(long now) { return first < 0 ? 0 : (int)Math.max(0, Math.min(100, (now - first) * 100 / 700)); }
}
