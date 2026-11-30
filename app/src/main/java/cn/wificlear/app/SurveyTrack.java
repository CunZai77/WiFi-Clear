package cn.wificlear.app;

/** Sampling policy independent of Android/ARCore. Coordinates must come from a real AR frame. */
final class SurveyTrack {
    enum Result { ACCEPTED, WAITING, LOST, INVALID, NO_WIFI, JUMP, LIMIT }
    private boolean active, continuous, hasPoint, candidate;
    private long started = -1, lastTime = -1, lastFrame, observedAt = -1;
    private float lastX, lastZ, candidateX, candidateZ;
    private int count, segment;
    private final long intervalMs;
    private float spacing;
    private String lastBssid;
    SurveyTrack() { this(1000, 0); }
    SurveyTrack(long interval, float distance) {
        if (interval < 100 || interval > 10000 || !Float.isFinite(distance) || distance < 0 || distance > 5) throw new IllegalArgumentException("sampling policy");
        intervalMs = interval; spacing = distance;
    }
    synchronized void setSpacing(float value) {
        if (count > 0 || active || !Float.isFinite(value) || value < .1f || value > 1) throw new IllegalStateException("采样间距仅在开始前设置"); spacing = value;
    }
    synchronized float spacing() { return spacing; }
    synchronized void start(long now) {
        if (active) return;
        if (started < 0) started = now;
        active = true; continuous = false; lastTime = -1; lastFrame = 0; observedAt = -1;
    }
    synchronized void pause() { active = false; continuous = false; candidate = false; }
    synchronized void lost() { continuous = false; }
    synchronized int count() { return count; }
    synchronized int segment() { return segment; }
    synchronized boolean expired(long now) { return count >= 3600 || (started >= 0 && now - started >= 3600000); }
    static boolean validBssid(String s) {
        return s != null && s.matches("(?i)([0-9a-f]{2}:){5}[0-9a-f]{2}")
            && !s.equalsIgnoreCase("00:00:00:00:00:00") && !s.equalsIgnoreCase("02:00:00:00:00:00")
            && !s.equalsIgnoreCase("ff:ff:ff:ff:ff:ff");
    }
    synchronized Result sample(long now, long frame, boolean tracking, float x, float z, int rssi, String bssid) {
        if (!active) return Result.WAITING;
        if (expired(now)) { pause(); return Result.LIMIT; }
        if (!tracking) { lost(); return Result.LOST; }
        if (frame <= 0 || frame <= lastFrame) return Result.WAITING;
        // Remember even frames rejected for interval; a repeated camera frame is never sampled later.
        lastFrame = frame;
        if (observedAt >= 0 && now - observedAt > 5000) continuous = false;
        observedAt = now;
        if (lastTime >= 0 && now - lastTime < intervalMs) return Result.WAITING;
        if (!SurveyMath.valid(x, z, rssi)) { lost(); return Result.INVALID; }
        if (!validBssid(bssid)) { lost(); return Result.NO_WIFI; }
        double distance = Math.hypot(x - lastX, z - lastZ);
        double seconds = lastTime < 0 ? 1 : Math.max(1, (now - lastTime) / 1000.0);
        if (hasPoint && seconds <= 5 && distance > Math.max(1.5, seconds * 2.0)) {
            continuous = false;
            // Require a second mutually consistent sample after a discontinuous relocalization.
            if (!candidate || Math.hypot(x - candidateX, z - candidateZ) > 1) {
                candidate = true; candidateX = x; candidateZ = z; lastTime = now;
                return Result.JUMP;
            }
        }
        if (spacing == 0 && lastTime >= 0 && now - lastTime > 5000) continuous = false;
        // A stationary live card still updates; distance points only move or mark a BSSID change.
        if (continuous && hasPoint && spacing > 0 && distance + 1e-6 < spacing && bssid.equalsIgnoreCase(lastBssid)) return Result.WAITING;
        if (!continuous) segment++;
        continuous = true; candidate = false; hasPoint = true;
        lastX = x; lastZ = z; lastTime = now; lastBssid = bssid; count++;
        return Result.ACCEPTED;
    }
    static String trackingHint(String cause) {
        if ("INSUFFICIENT_LIGHT".equals(cause)) return "光线不足 · 请打开照明，避开过暗区域";
        if ("INSUFFICIENT_FEATURES".equals(cause)) return "地面纹理不足 · 对准有纹理的地面，避开纯色、玻璃与反光面";
        if ("EXCESSIVE_MOTION".equals(cause)) return "移动过快 · 请放慢移动并保持手机平稳";
        if ("CAMERA_UNAVAILABLE".equals(cause)) return "相机暂被占用 · 关闭其他相机应用后重试";
        if ("BAD_STATE".equals(cause)) return "跟踪状态异常 · 保存后重新打开勘测";
        return "正在建立空间跟踪 · 缓慢左右移动手机，观察有纹理的地面";
    }
    static String startupHint(String cause) {
        if (cause.contains("UserDeclined")) return "AR 服务安装已取消 · 点击重试继续安装";
        if (cause.contains("ApkTooOld") || cause.contains("ArcoreNotInstalled")) return "需要安装或更新 Google Play Services for AR · 点击重试";
        if (cause.contains("SdkTooOld")) return "当前 AR SDK 与手机服务不兼容 · 请更新应用";
        if (cause.contains("DeviceNotCompatible") || "UNSUPPORTED_DEVICE_NOT_CAPABLE".equals(cause)) return "此设备未通过 ARCore 兼容检查 · 可返回工具箱进行手动点位勘测";
        if (cause.contains("CameraNotAvailable")) return "相机启动失败 · 关闭其他相机应用后点击重试";
        if (cause.contains("SecurityException")) return "相机权限未开启 · 点击重试授权";
        if (cause.contains("UNKNOWN")) return "AR 环境检查暂未完成 · 检查网络后点击重试";
        return "AR 启动或渲染出现异常 · 点击重试；诊断信息可在本机查看";
    }
}
