// Read before the first line of every Luau source file (../src/lib.rs). C maths
// libraries give different bits on each platform, so Luau calls the functions in
// crates/sim-script/src/math.rs instead. This covers `math.*`,
// the `^` operator and constants that the compiler works out in advance.
//
// Not listed, because IEEE 754 makes them exact: sqrt, fmod, ldexp, floor, ceil.
//
// Do not name this file math.h or put its folder on the include path. The C++ libraries
// of Windows and macOS include <math.h> from the middle of their own headers, and those
// headers would then be read again before they are complete.

#ifndef JAMLONG_MATHS_H
#define JAMLONG_MATHS_H

// Every C++ header that Luau uses, so that the macros below do not reach into them.
#include <algorithm>
#include <array>
#include <bitset>
#include <chrono>
#include <climits>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <exception>
#include <functional>
#include <initializer_list>
#include <iterator>
#include <limits>
#include <list>
#include <memory>
#include <mutex>
#include <new>
#include <optional>
#include <stdexcept>
#include <string>
#include <string_view>
#include <tuple>
#include <type_traits>
#include <unordered_map>
#include <unordered_set>
#include <utility>
#include <vector>

#include <math.h>
#include <stdlib.h>

extern "C"
{
    double jamlong_acos(double x);
    double jamlong_asin(double x);
    double jamlong_atan(double x);
    double jamlong_atan2(double y, double x);
    double jamlong_cos(double x);
    double jamlong_cosh(double x);
    double jamlong_exp(double x);
    double jamlong_log(double x);
    double jamlong_log10(double x);
    double jamlong_log2(double x);
    double jamlong_pow(double x, double y);
    double jamlong_sin(double x);
    double jamlong_sinh(double x);
    double jamlong_tan(double x);
    double jamlong_tanh(double x);
}

// For callers that write `std::log2(x)`.
namespace std
{
using ::jamlong_acos;
using ::jamlong_asin;
using ::jamlong_atan;
using ::jamlong_atan2;
using ::jamlong_cos;
using ::jamlong_cosh;
using ::jamlong_exp;
using ::jamlong_log;
using ::jamlong_log10;
using ::jamlong_log2;
using ::jamlong_pow;
using ::jamlong_sin;
using ::jamlong_sinh;
using ::jamlong_tan;
using ::jamlong_tanh;
}

// clang-format off
#define acos(x) jamlong_acos(x)
#define asin(x) jamlong_asin(x)
#define atan(x) jamlong_atan(x)
#define atan2(y, x) jamlong_atan2(y, x)
#define cos(x) jamlong_cos(x)
#define cosh(x) jamlong_cosh(x)
#define exp(x) jamlong_exp(x)
#define log(x) jamlong_log(x)
#define log10(x) jamlong_log10(x)
#define log2(x) jamlong_log2(x)
#define pow(x, y) jamlong_pow(x, y)
#define sin(x) jamlong_sin(x)
#define sinh(x) jamlong_sinh(x)
#define tan(x) jamlong_tan(x)
#define tanh(x) jamlong_tanh(x)
// clang-format on

#endif
