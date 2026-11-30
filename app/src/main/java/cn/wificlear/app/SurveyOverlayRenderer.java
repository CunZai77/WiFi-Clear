package cn.wificlear.app;

import android.opengl.GLES20;
import android.opengl.Matrix;
import com.google.ar.core.Plane;
import com.google.ar.core.TrackingState;
import java.nio.*;
import java.util.*;
import org.json.JSONObject;

/** Real AR plane polygons and recorded local trajectory are projected in the camera's 3D frame. */
final class SurveyOverlayRenderer {
    private int program, position, color, mvp, pointSize, round;
    private final float[] model = new float[16], matrix = new float[16];
    private final LinkedHashMap<Plane, Grid> grids = new LinkedHashMap<>();
    private FloatBuffer route, routeColors, lines, lineColors;
    private int routeCount, lineCount, lastCount = -1, lastMetric = -1;
    private long gridAt;
    private static final class Grid { FloatBuffer vertices; int count; }
    private static FloatBuffer buffer(float[] values) { FloatBuffer b = ByteBuffer.allocateDirect(values.length * 4).order(ByteOrder.nativeOrder()).asFloatBuffer(); b.put(values).position(0); return b; }
    private static int shader(int type, String source) {
        int s = GLES20.glCreateShader(type); GLES20.glShaderSource(s, source); GLES20.glCompileShader(s);
        int[] ok = new int[1]; GLES20.glGetShaderiv(s, GLES20.GL_COMPILE_STATUS, ok, 0);
        if (ok[0] == 0) { String error = GLES20.glGetShaderInfoLog(s); GLES20.glDeleteShader(s); throw new IllegalStateException(error); } return s;
    }
    void create() {
        grids.clear(); lastCount = lastMetric = -1;
        program = GLES20.glCreateProgram();
        int vs = shader(GLES20.GL_VERTEX_SHADER, "uniform mat4 m;uniform float size;attribute vec3 p;attribute vec4 c;varying vec4 tint;void main(){gl_Position=m*vec4(p,1.);gl_PointSize=size;tint=c;}");
        int fs = shader(GLES20.GL_FRAGMENT_SHADER, "precision mediump float;uniform float uRound;varying vec4 tint;void main(){if(uRound>0.5&&distance(gl_PointCoord,vec2(0.5))>0.5)discard;gl_FragColor=tint;}");
        GLES20.glAttachShader(program, vs); GLES20.glAttachShader(program, fs); GLES20.glLinkProgram(program); GLES20.glDeleteShader(vs); GLES20.glDeleteShader(fs);
        int[] ok = new int[1]; GLES20.glGetProgramiv(program, GLES20.GL_LINK_STATUS, ok, 0);
        if (ok[0] == 0) throw new IllegalStateException(GLES20.glGetProgramInfoLog(program));
        position = GLES20.glGetAttribLocation(program, "p"); color = GLES20.glGetAttribLocation(program, "c"); mvp = GLES20.glGetUniformLocation(program, "m"); pointSize = GLES20.glGetUniformLocation(program, "size"); round = GLES20.glGetUniformLocation(program, "uRound");
    }
    private void begin(float[] clip, float size) {
        GLES20.glUseProgram(program); GLES20.glEnable(GLES20.GL_BLEND); GLES20.glBlendFunc(GLES20.GL_SRC_ALPHA, GLES20.GL_ONE_MINUS_SRC_ALPHA); GLES20.glDisable(GLES20.GL_DEPTH_TEST);
        GLES20.glUniformMatrix4fv(mvp, 1, false, clip, 0); GLES20.glUniform1f(pointSize, size); GLES20.glEnableVertexAttribArray(position);
    }
    private void end() { GLES20.glDisableVertexAttribArray(position); GLES20.glDisableVertexAttribArray(color); GLES20.glDisable(GLES20.GL_BLEND); }
    int drawPlanes(Collection<Plane> planes, float[] clip, long now, float density) {
        if (program == 0) return 0;
        if (now - gridAt >= 250 || grids.isEmpty()) {
            gridAt = now; grids.clear();
            for (Plane p : planes) {
                if (grids.size() >= 8) break;
                if (p.getTrackingState() != TrackingState.TRACKING || p.getType() != Plane.Type.HORIZONTAL_UPWARD_FACING || p.getSubsumedBy() != null) continue;
                FloatBuffer poly = p.getPolygon().duplicate(); float[] polygon = new float[poly.remaining()]; poly.get(polygon);
                float[] data = SurveyGeometry.grid(polygon, .25f, 256); Grid g = new Grid(); g.count = data.length / 3; g.vertices = buffer(data); grids.put(p, g);
            }
        }
        int count = 0;
        for (Map.Entry<Plane, Grid> entry : grids.entrySet()) {
            Plane p = entry.getKey(); Grid g = entry.getValue();
            if (p.getTrackingState() != TrackingState.TRACKING || p.getSubsumedBy() != null || g.count == 0) continue;
            p.getCenterPose().toMatrix(model, 0); Matrix.multiplyMM(matrix, 0, clip, 0, model, 0); begin(matrix, 5 * density);
            GLES20.glDisableVertexAttribArray(color); GLES20.glVertexAttrib4f(color, .84f, .98f, .94f, .65f); GLES20.glUniform1f(round, 1);
            g.vertices.position(0); GLES20.glVertexAttribPointer(position, 3, GLES20.GL_FLOAT, false, 0, g.vertices); GLES20.glDrawArrays(GLES20.GL_POINTS, 0, g.count); count += g.count; end();
        }
        return count;
    }
    private static int tint(JSONObject p, int metric) {
        if (metric == 2) { int f = p.optInt("frequency"); return f < 3000 ? 0xff21b8b8 : f < 5925 ? 0xff158bee : 0xff956ce3; }
        if (metric == 1) { int s = p.optInt("speed"); return !p.has("speed") ? 0xff929a98 : s >= 1000 ? 0xff25b187 : s >= 300 ? 0xffa0c854 : 0xffdf9d46; }
        if (metric == 3) return 0xff9e7bef;
        int r = p.optInt("rssi"); return r >= -60 ? 0xff25b187 : r >= -70 ? 0xffa0c854 : r >= -80 ? 0xffdf9d46 : 0xffe66c65;
    }
    private static void vertex(ArrayList<Float> v, JSONObject p) { v.add((float)p.optDouble("x")); v.add(.025f); v.add((float)p.optDouble("z")); }
    private static void rgba(ArrayList<Float> c, int color) { c.add(((color >> 16) & 255) / 255f); c.add(((color >> 8) & 255) / 255f); c.add((color & 255) / 255f); c.add(.95f); }
    private static float[] array(ArrayList<Float> a) { float[] b = new float[a.size()]; for (int i = 0; i < b.length; i++) b[i] = a.get(i); return b; }
    void updateTrack(List<JSONObject> points, int metric) {
        if (lastCount == points.size() && lastMetric == metric) return; lastCount = points.size(); lastMetric = metric;
        ArrayList<Float> pv = new ArrayList<>(), pc = new ArrayList<>(), lv = new ArrayList<>(), lc = new ArrayList<>(); JSONObject previous = null;
        for (int i = Math.max(0, points.size() - 180); i < points.size(); i++) {
            JSONObject p = points.get(i); int c = tint(p, metric); vertex(pv, p); rgba(pc, c);
            if (previous != null && previous.optInt("segment") == p.optInt("segment")) { vertex(lv, previous); rgba(lc, tint(previous, metric)); vertex(lv, p); rgba(lc, c); } previous = p;
        }
        routeCount = pv.size() / 3; lineCount = lv.size() / 3; route = buffer(array(pv)); routeColors = buffer(array(pc)); lines = buffer(array(lv)); lineColors = buffer(array(lc));
    }
    int drawTrack(float[] clip, float density) {
        if (program == 0 || routeCount == 0) return 0; begin(clip, 9 * density); GLES20.glEnableVertexAttribArray(color);
        if (lineCount > 0) { GLES20.glUniform1f(round, 0); GLES20.glLineWidth(2); lines.position(0); lineColors.position(0); GLES20.glVertexAttribPointer(position, 3, GLES20.GL_FLOAT, false, 0, lines); GLES20.glVertexAttribPointer(color, 4, GLES20.GL_FLOAT, false, 0, lineColors); GLES20.glDrawArrays(GLES20.GL_LINES, 0, lineCount); }
        GLES20.glUniform1f(round, 1); route.position(0); routeColors.position(0); GLES20.glVertexAttribPointer(position, 3, GLES20.GL_FLOAT, false, 0, route); GLES20.glVertexAttribPointer(color, 4, GLES20.GL_FLOAT, false, 0, routeColors); GLES20.glDrawArrays(GLES20.GL_POINTS, 0, routeCount); end(); return routeCount;
    }
}
