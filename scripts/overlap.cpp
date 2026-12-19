// Rolling fingerprints find candidates. Confirm every match against actual bytes.
#include <iostream>
#include <string>
#include <string_view>
#include <unordered_map>
#include <vector>
#include <set>
#include <cstdint>
using namespace std;
struct Source { string name, text; };
struct Position { size_t file, offset; };
int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    unordered_map<uint64_t, vector<Position>> index;
    vector<bool> used(1<<24);
    constexpr unsigned mask = (1<<24)-1;
    vector<Source> sources;
    set<size_t> failed;
    string mode, path;
    size_t length, scanned = 0;
    uint64_t power = 1;
    for (int k=0; k<64; ++k) power *= 257;
    while (cin >> mode >> length && getline(cin, path)) {
        string data(length, ' ');
        if (!cin.read(data.data(), length)) return 2;
        const bool build = mode == "index";
        if (!build) ++scanned;
        uint64_t h = 0;
        for (size_t i=0; i<length; ++i) {
            h = h*257 + (unsigned char)data[i];
            if (i>=64) h -= power * (unsigned char)data[i-64];
            if (i<63) continue;
            size_t at = i-63;
            if (build) {
                if (at%32==0) {
                    used[h & mask] = true;
                    index[h].push_back({sources.size(), at});
                }
                continue;
            }
            if (!used[h & mask]) continue;
            auto hits = index.find(h);
            if (hits==index.end()) continue;
            for (auto [f,pos]: hits->second) {
                if (failed.count(f)) continue;
                const auto& original = sources[f].text;
                size_t left = 0;
                while (left<32 && left<min(at,pos) && original[pos-left-1]==data[at-left-1]) ++left;
                if (at-left+96<=length && original.compare(pos-left,96,data,at-left,96)==0) {
                    // Short syntax-only matches (imports, schema fragments and boilerplate)
                    // are common. Require a longer run when punctuation dominates.
                    size_t start = pos-left;
                    size_t syntax = 0;
                    for (size_t j=start; j<start+96; ++j)
                        syntax += string_view("{}=();<>[]\\").find(original[j])!=string_view::npos;
                    if (syntax>=4 && (at-left+256>length ||
                        original.compare(start,256,data,at-left,256)!=0)) continue;
                    cerr << "Overlap in" << sources[f].name << " with" << path << " at byte " << pos-left << '\n';
                    failed.insert(f);
                }
            }
        }
        if (build) sources.push_back({path, move(data)});
    }
    cout << sources.size() << " tracked inputs, " << scanned << " reference inputs, " << failed.size() << " matching files\n";
    if (!scanned || sources.empty()) return 2;
    return !failed.empty();
}
