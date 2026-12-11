#pragma once

#include "../vendor/json.hpp"
#include <algorithm>
#include <cctype>
#include <cmath>
#include <sstream>
#include <string>
#include <vector>

using json = nlohmann::json;

struct Item {
    int id = 0;
    std::string type;        // "LOST" | "FOUND"
    std::string status;      // "OPEN" | "MATCHED" | "CLAIMED" | "RETURNED"
    std::string title;
    std::string description;
    std::string category;    // lowercase: wallet, keys, phone, backpack, bottle, glasses, other
    std::string location;    // lowercase
    std::string date;        // YYYY-MM-DD
    std::vector<std::string> keywords;
    std::string imageUrl;    // e.g. "/uploads/item_43.jpg" or empty
};

struct Claim {
    int id = 0;
    int itemId = 0;
    std::string claimerName;
    std::string claimerContact;
    std::string proof;
    std::string status;      // "PENDING" | "APPROVED" | "REJECTED"
};

struct MatchResult {
    int score = 0;
    Item item;
    std::vector<std::string> reasons;
};

inline std::string to_lower(std::string s) {
    std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c) {
        return static_cast<char>(std::tolower(c));
    });
    return s;
}

inline std::string to_upper(std::string s) {
    std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c) {
        return static_cast<char>(std::toupper(c));
    });
    return s;
}

inline std::string trim(const std::string& s) {
    std::size_t start = 0;
    while (start < s.size() && std::isspace(static_cast<unsigned char>(s[start]))) {
        ++start;
    }
    std::size_t end = s.size();
    while (end > start && std::isspace(static_cast<unsigned char>(s[end - 1]))) {
        --end;
    }
    return s.substr(start, end - start);
}

inline std::string get_str(const json& obj, const char* key) {
    if (!obj.is_object() || !obj.contains(key)) return "";
    const auto& val = obj[key];
    return val.is_string() ? val.get<std::string>() : "";
}

inline bool is_valid_item_type(const std::string& t) {
    return t == "LOST" || t == "FOUND";
}

inline bool is_valid_item_status(const std::string& st) {
    return st == "OPEN" || st == "MATCHED" || st == "CLAIMED" || st == "RETURNED";
}

inline bool is_digits_only(const std::string& s, std::size_t min_len, std::size_t max_len) {
    if (s.size() < min_len || s.size() > max_len) return false;
    for (unsigned char c : s) {
        if (!std::isdigit(c)) return false;
    }
    return true;
}

inline std::vector<std::string> extract_keywords(
    const std::string& title,
    const std::string& description,
    const std::string& category) {
    static const std::vector<std::string> stopwords = {
        "the", "and", "with", "near", "from", "inside", "for", "was", "found", "lost", "item"
    };

    std::string combined = to_lower(title + " " + description + " " + category);
    for (char& ch : combined) {
        unsigned char uc = static_cast<unsigned char>(ch);
        if (!std::isalnum(uc) && ch != '-') {
            ch = ' ';
        }
    }

    std::vector<std::string> tokens;
    std::istringstream iss(combined);
    std::string word;
    while (iss >> word) {
        if (word.size() < 3) continue;
        if (std::find(stopwords.begin(), stopwords.end(), word) != stopwords.end()) continue;
        if (std::find(tokens.begin(), tokens.end(), word) == tokens.end()) {
            tokens.push_back(word);
        }
        if (tokens.size() >= 8) break;
    }
    return tokens;
}

inline long parse_date_days(const std::string& ymd) {
    if (ymd.size() != 10 || ymd[4] != '-' || ymd[7] != '-') return -1;
    try {
        int y = std::stoi(ymd.substr(0, 4));
        int m = std::stoi(ymd.substr(5, 2));
        int d = std::stoi(ymd.substr(8, 2));
        // Simple approximate day count sufficient for day-difference scoring
        return static_cast<long>(y) * 365L + static_cast<long>(m) * 30L + static_cast<long>(d);
    } catch (...) {
        return -1;
    }
}

inline MatchResult score_pair(const Item& a, const Item& b) {
    MatchResult result;
    result.item = b;

    if (a.category == b.category && !a.category.empty()) {
        result.score += 40;
        result.reasons.push_back("Same category (+40)");
    }

    if (!a.location.empty() && !b.location.empty()) {
        if (a.location == b.location) {
            result.score += 25;
            result.reasons.push_back("Same location (+25)");
        } else if (a.location.find(b.location) != std::string::npos ||
                   b.location.find(a.location) != std::string::npos) {
            result.score += 12;
            result.reasons.push_back("Nearby location (+12)");
        }
    }

    long da = parse_date_days(a.date);
    long db = parse_date_days(b.date);
    if (da >= 0 && db >= 0) {
        long diff = std::abs(da - db);
        if (diff <= 1) {
            result.score += 15;
            result.reasons.push_back("Date within 1 day (+15)");
        } else if (diff <= 7) {
            result.score += 8;
            result.reasons.push_back("Date within 7 days (+8)");
        }
    }

    int shared = 0;
    for (const auto& kw : a.keywords) {
        if (std::find(b.keywords.begin(), b.keywords.end(), kw) != b.keywords.end()) {
            ++shared;
        }
    }
    if (shared > 0) {
        int kw_pts = std::min(20, shared * 5);
        result.score += kw_pts;
        result.reasons.push_back("Shared keywords (+" + std::to_string(kw_pts) + ")");
    }

    return result;
}

inline bool decode_data_url_image(
    const std::string& dataUrl,
    std::string& outExt,
    std::string& outBytes) {
    if (dataUrl.empty() || dataUrl.size() > 3000000) return false;

    std::string ext;
    std::size_t prefixLen = 0;
    if (dataUrl.rfind("data:image/jpeg;base64,", 0) == 0) {
        ext = "jpg";
        prefixLen = 23;
    } else if (dataUrl.rfind("data:image/jpg;base64,", 0) == 0) {
        ext = "jpg";
        prefixLen = 22;
    } else if (dataUrl.rfind("data:image/png;base64,", 0) == 0) {
        ext = "png";
        prefixLen = 22;
    } else if (dataUrl.rfind("data:image/webp;base64,", 0) == 0) {
        ext = "webp";
        prefixLen = 23;
    } else {
        return false;
    }

    static const int T[256] = {
        -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
        -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
        -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,62,-1,-1,-1,63,
        52,53,54,55,56,57,58,59,60,61,-1,-1,-1,-1,-1,-1,
        -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9,10,11,12,13,14,
        15,16,17,18,19,20,21,22,23,24,25,-1,-1,-1,-1,-1,
        -1,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,
        41,42,43,44,45,46,47,48,49,50,51,-1,-1,-1,-1,-1,
        -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
        -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
        -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
        -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
        -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
        -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
        -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,
        -1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1
    };

    outBytes.clear();
    outBytes.reserve((dataUrl.size() - prefixLen) * 3 / 4);
    int val = 0;
    int valb = -8;
    for (std::size_t i = prefixLen; i < dataUrl.size(); ++i) {
        unsigned char c = static_cast<unsigned char>(dataUrl[i]);
        if (c == '=') break;
        int d = T[c];
        if (d == -1) {
            if (std::isspace(c)) continue;
            return false;
        }
        val = (val << 6) + d;
        valb += 6;
        if (valb >= 0) {
            outBytes.push_back(static_cast<char>((val >> valb) & 0xFF));
            valb -= 8;
        }
    }

    if (outBytes.empty()) return false;
    outExt = ext;
    return true;
}

inline json item_to_json(const Item& item) {
    return json{
        {"id", item.id},
        {"type", item.type},
        {"status", item.status},
        {"title", item.title},
        {"description", item.description},
        {"category", item.category},
        {"location", item.location},
        {"date", item.date},
        {"keywords", item.keywords},
        {"imageUrl", item.imageUrl}
    };
}

inline json claim_to_json(const Claim& claim, int position = 0) {
    json j = {
        {"id", claim.id},
        {"itemId", claim.itemId},
        {"claimerName", claim.claimerName},
        {"claimerContact", claim.claimerContact},
        {"proof", claim.proof},
        {"status", claim.status}
    };
    if (position > 0) {
        j["position"] = position;
    }
    return j;
}
