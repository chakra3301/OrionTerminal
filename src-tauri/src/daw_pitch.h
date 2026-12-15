// Single-writer, allocation-free pitch corrector for the input callback.
// pitchMonitor.ts mirrors this algorithm in the browser. Each read head
// spans one detected period and both channels use the same pitch estimate.
#ifndef ORION_DAW_PITCH
#define ORION_DAW_PITCH
#include <math.h>
#include <stdint.h>
#include <stdbool.h>

typedef struct {
    uint32_t level, print, mask, speed, strength, reference, minimum, side;
} OrionMonitor;

static bool orion_monitor_valid(OrionMonitor p) {
    return p.level <= 50 && p.print <= 1 && p.mask <= 4095 && p.speed <= 300 &&
        p.strength <= 100 && p.reference >= 400 && p.reference <= 480 &&
        p.minimum >= 55 && p.minimum <= 300 && p.side <= 2 && (!p.print || p.mask);
}

// 8–192 kHz with rounded decimation to ~11 kHz (at most 16537.5 Hz)
// and ≥55 Hz analysis floor. All fields initially zero.
typedef struct {
    OrionMonitor s;
    int divide, delay, first, last, len, historyLen;
    float left[7020], right[7020], history[620], corr[312];
    int write, at, count, probe, key;
    bool ready, draining;
    double rate, downRate, mean, period, desired, cents, want, phase;
    double attack, slew, envelope, hz, aim;
} OrionPitch;

static void orion_pitch_init(OrionPitch *p, int rate, OrionMonitor s) {
    p->s = s;
    p->rate = rate;
    p->divide = (int)round(rate / 11025.);
    p->downRate = rate / (double)p->divide;
    p->last = (int)ceil(p->downRate / s.minimum) + 1;
    p->first = (int)floor(p->downRate / 1200.);
    p->delay = (int)ceil((double)rate / s.minimum) + 2;
    p->len = 2 * p->delay + 8;
    p->historyLen = 2 * p->last + 1;
    p->key = -100;
    p->period = p->desired = rate / 200.;
    p->attack = 1 - exp(-1 / (.003 * rate));
    p->slew = 1 - exp(-1 / (.001 * rate * fmax(1, s.speed)));
}
static double orion_pitch_detect(OrionPitch *p) {
    double energy = 0;
    int n = p->historyLen, start = p->write + n - 1;
    for (int i = 0; i < p->last; ++i) {
        double x = p->history[(start - i) % n];
        energy += x * x;
    }
    if (energy < p->last * 1e-6) return 0;
    int best = p->first;
    for (int lag = best - 1; lag <= p->last; ++lag) {
        double cross = 0, power = 0;
        for (int k = 0; k < p->last; ++k) {
            double x = p->history[(start - k) % n], y = p->history[(start - k - lag) % n];
            cross += x * y;
            power += y * y;
        }
        p->corr[lag] = (float)(2 * cross / (energy + power));
        if (lag <= p->first) continue;
        double peak = p->corr[lag - 1];
        if (peak > p->corr[lag] && peak >= p->corr[lag - 2]) {
            if (peak > .88) { best = lag - 1; break; }
            if (peak > p->corr[best]) best = lag - 1;
        }
    }
    double a = p->corr[best - 1], b = p->corr[best], c = p->corr[best + 1];
    if (b < .74 || b < a || b < c) return 0;
    double denom = a + c - 2 * b;
    double f = p->downRate / (best + .5 * (a - c) / (denom ? denom : 1));
    return f >= p->s.minimum && f <= 1200 ? f : 0;
}
static void orion_pitch_tune(OrionPitch *p, double hz) {
    double note = hz ? 69 + 12 * log2(hz / p->s.reference) : 0;
    int target = -100;
    double distance = 7;
    if (hz) {
        int nearest = (int)round(note);
        for (int i = nearest - 6; i <= nearest + 6; ++i) {
            double cost = fabs(i - note) - (p->key == i ? .09 : 0);
            if ((p->s.mask & (1u << (i % 12))) && cost < distance) {
                distance = cost;
                target = i;
            }
        }
    }
    p->key = target;
    p->hz = hz;
    p->aim = target >= 0 ? p->s.reference * exp2((target - 69) / 12.) : 0;
    if (p->aim) {
        p->desired = p->rate / hz;
        p->want = (target - note) * p->s.strength;
        if (p->envelope < .01) {
            p->period = p->desired;
            p->phase = p->cents = 0;
        }
    } else p->want = 0;
}
static void orion_pitch_tick(OrionPitch *p, float *l, float *r) {
    p->left[p->at] = *l;
    p->right[p->at] = *r;
    p->mean += p->s.side == 1 ? *l : p->s.side == 2 ? *r : .5 * (*l + *r);
    if (++p->count == p->divide) {
        p->history[p->write] = (float)(p->mean / p->divide);
        p->write = (p->write + 1) % p->historyLen;
        p->count = 0;
        p->mean = 0;
        if (!p->write) p->ready = true;
        if (!p->draining && p->ready && --p->probe <= 0) {
            orion_pitch_tune(p, orion_pitch_detect(p));
            p->probe = (int)round(.005 * p->downRate);
        }
    }
    p->envelope += p->attack * ((p->aim && p->s.strength ? 1.0 : 0.0) - p->envelope);
    p->cents += p->slew * (p->want - p->cents);
    p->period += p->attack * (p->desired - p->period);
    int n = p->len, dry = (p->at + n - p->delay) % n;
    p->at = (p->at + 1) % n;
    *l = p->left[dry];
    *r = p->right[dry];
    if (p->envelope < .0001) return;
    p->phase += (exp2(p->cents / 1200) - 1) / p->period;
    p->phase -= floor(p->phase);
    double t1 = dry + p->phase * p->period + n, t2 = t1 - p->period;
    int u = (int)floor(t1), v = (int)floor(t2);
    double f = t1 - u, g = t2 - v, mix = p->phase * p->phase * (3 - 2 * p->phase);
    int i = u % n, j = (u + 1) % n, k = v % n, h = (v + 1) % n;
    double a = (1 - mix) * ((1 - f) * p->left[i] + f * p->left[j])
        + mix * ((1 - g) * p->left[k] + g * p->left[h]);
    double b = (1 - mix) * ((1 - f) * p->right[i] + f * p->right[j])
        + mix * ((1 - g) * p->right[k] + g * p->right[h]);
    *l += (float)((a - *l) * p->envelope);
    *r += (float)((b - *r) * p->envelope);
}
#endif
