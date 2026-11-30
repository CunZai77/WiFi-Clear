package cn.wificlear.app;

import java.util.ArrayList;

/** Plane-local grid geometry. Dots visualize an AR polygon, not raw feature points or precision. */
final class SurveyGeometry {
    static boolean inside(float[] polygon, float x, float z) {
        if (polygon == null || polygon.length < 6 || polygon.length % 2 != 0 || !Float.isFinite(x) || !Float.isFinite(z)) return false;
        double sign = 0;
        for (int i = 0; i < polygon.length; i += 2) {
            int j = (i + 2) % polygon.length;
            if (!Float.isFinite(polygon[i]) || !Float.isFinite(polygon[i + 1])) return false;
            double cross = (polygon[j] - polygon[i]) * (double)(z - polygon[i + 1]) - (polygon[j + 1] - polygon[i + 1]) * (double)(x - polygon[i]);
            if (Math.abs(cross) < 1e-6) continue;
            if (sign != 0 && sign * cross < 0) return false;
            sign = cross;
        }
        return sign != 0;
    }
    static float[] grid(float[] polygon, float spacing, int limit) {
        if (polygon == null || polygon.length < 6 || polygon.length > 4096 || polygon.length % 2 != 0 || !Float.isFinite(spacing) || spacing < .05f || limit < 1 || limit > 1024) return new float[0];
        float minX = Float.MAX_VALUE, minZ = Float.MAX_VALUE, maxX = -Float.MAX_VALUE, maxZ = -Float.MAX_VALUE;
        for (int i = 0; i < polygon.length; i += 2) {
            float x = polygon[i], z = polygon[i + 1];
            if (!Float.isFinite(x) || !Float.isFinite(z) || Math.abs(x) > 10000 || Math.abs(z) > 10000) return new float[0];
            minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
        }
        float step = Math.max(spacing, (float)Math.sqrt((maxX - minX) * (double)(maxZ - minZ) / limit));
        step = Math.max(step, Math.max(maxX - minX, maxZ - minZ) / 128);
        if (maxX == minX || maxZ == minZ) return new float[0];
        ArrayList<Float> values = new ArrayList<>();
        int nx = Math.min(128, (int)Math.ceil((maxX - minX) / step)), nz = Math.min(128, (int)Math.ceil((maxZ - minZ) / step));
        for (int iz = 0; iz <= nz && values.size() < limit * 3; iz++) {
            float z = minZ + iz * step;
            for (int ix = 0; ix <= nx && values.size() < limit * 3; ix++) {
                float x = minX + ix * step;
                if (inside(polygon, x, z)) { values.add(x); values.add(.003f); values.add(z); }
            }
        }
        // A small real polygon can fall entirely between lattice intersections. Its convex centroid
        // is still inside the detected surface; never add dots outside its actual boundary.
        if (values.isEmpty()) {
            float x=0,z=0;for(int i=0;i<polygon.length;i+=2){x+=polygon[i];z+=polygon[i+1];}x/=polygon.length/2;z/=polygon.length/2;
            if(inside(polygon,x,z)){values.add(x);values.add(.003f);values.add(z);}
        }
        float[] out = new float[values.size()]; for (int i = 0; i < out.length; i++) out[i] = values.get(i); return out;
    }
}
