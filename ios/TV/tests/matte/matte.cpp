// Regner ut funksjonene i SimMath.h for tallene på stdin (x, y som double) og skriver svarene. Kjøres av kjor.mjs.
#include "../../Motor/SimMath.h"
#include <cstdio>

int main() {
    double in[2];
    while (std::fread(in, 8, 2, stdin) == 2) {
        double x = in[0], y = in[1];
        double out[] = { sim::sin(x), sim::cos(x), sim::exp(x), sim::tanh(x), sim::hypot(x, y), sim::pow(std::fabs(x), y) };
        std::fwrite(out, 8, 6, stdout);
    }
}
