#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0A00
#endif

#include "../vendor/httplib.h"
#include "../vendor/json.hpp"
#include "../include/hash_table.h"
#include "../include/linked_list.h"
#include "../include/models.h"
#include "../include/queue.h"

#include <algorithm>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <mutex>
#include <sstream>
#include <string>
#include <vector>

using json = nlohmann::json;
namespace fs = std::filesystem;

class LostFoundStore {
private:
    HashTable<Item> itemsById_;
    Queue<Claim> pendingClaims_;
    int nextItemId_ = 1;
    int nextClaimId_ = 1;
    std::string dataFilePath_ = "data/data.json";
    mutable std::mutex mtx_;

    void save_to_disk_unlocked() const {
        if (dataFilePath_.empty()) return;

        std::error_code ec;
        fs::path target(dataFilePath_);
        if (target.has_parent_path()) {
            fs::create_directories(target.parent_path(), ec);
        }

        std::vector<Item> allItems;
        itemsById_.for_each([&](const std::string&, const Item& item) {
            allItems.push_back(item);
        });
        std::sort(allItems.begin(), allItems.end(), [](const Item& a, const Item& b) {
            return a.id < b.id;
        });

        json itemsJson = json::array();
        for (const auto& item : allItems) {
            itemsJson.push_back(item_to_json(item));
        }

        json claimsJson = json::array();
        pendingClaims_.for_each([&](const Claim& c) {
            claimsJson.push_back(claim_to_json(c));
        });

        json snapshot = {
            {"nextItemId", nextItemId_},
            {"nextClaimId", nextClaimId_},
            {"items", itemsJson},
            {"claims", claimsJson}
        };

        fs::path tmpPath = target;
        tmpPath += ".tmp";

        {
            std::ofstream out(tmpPath, std::ios::binary | std::ios::trunc);
            if (!out.is_open()) return;
            out << snapshot.dump(2) << "\n";
            out.flush();
            if (!out.good()) return;
        }

        fs::rename(tmpPath, target, ec);
        if (ec) {
            // Fallback overwrite on Windows if target replace fails
            fs::remove(target, ec);
            ec.clear();
            fs::rename(tmpPath, target, ec);
        }
    }

    void seed_unlocked() {
        const std::vector<Item> samples = {
            {42, "LOST", "MATCHED", "Black leather wallet",
             "Contains student ID card, metro pass, and a library card.",
             "wallet", "building b", "2026-11-24", {"black", "leather", "wallet", "student", "card"}},
            {17, "FOUND", "MATCHED", "Dark bifold wallet near Building B",
             "Found on the second-floor bench outside lecture hall B2.",
             "wallet", "building b", "2026-11-24", {"dark", "wallet", "bifold", "building", "card"}},
            {24, "FOUND", "OPEN", "Brown cardholder wallet",
             "Slim leather cardholder handed in at the engineering lobby.",
             "wallet", "engineering hall", "2026-11-22", {"brown", "wallet", "cardholder", "leather"}},
            {31, "LOST", "OPEN", "Silver keychain with blue lanyard",
             "Three brass keys and a lab locker fob on a blue campus lanyard.",
             "keys", "central library", "2026-11-25", {"silver", "keys", "lanyard", "blue", "lab"}},
            {33, "FOUND", "CLAIMED", "iPhone 14 in clear MagSafe case",
             "Left on a study table near the quiet reading room windows.",
             "phone", "central library", "2026-11-23", {"iphone", "phone", "clear", "case", "library"}},
            {35, "LOST", "OPEN", "Navy canvas laptop backpack",
             "15-inch backpack with a physics notebook and silver charger inside.",
             "backpack", "student union", "2026-11-21", {"navy", "backpack", "laptop", "notebook"}},
            {37, "FOUND", "RETURNED", "Matte black insulated water bottle",
             "750ml stainless bottle with a small mountain sticker on the side.",
             "bottle", "sports complex", "2026-11-19", {"black", "bottle", "insulated", "sticker"}},
            {39, "FOUND", "OPEN", "Tortoiseshell reading glasses",
             "Found inside a dark grey hard case near Cafeteria West.",
             "glasses", "cafeteria west", "2026-11-26", {"glasses", "tortoiseshell", "case", "cafeteria"}}
        };

        for (const auto& item : samples) {
            itemsById_.put(std::to_string(item.id), item);
            if (item.id >= nextItemId_) nextItemId_ = item.id + 1;
        }

        const std::vector<Claim> initialClaims = {
            {3, 17, "Ahmed Hassan", "01012345678",
             "Student ID inside ends with 4821 and blue metro pass.", "PENDING"},
            {4, 33, "Sara Mahmoud", "01198765432",
             "Lock screen photo is a golden retriever and battery is ~40%.", "PENDING"}
        };

        for (const auto& c : initialClaims) {
            pendingClaims_.enqueue(c);
            if (c.id >= nextClaimId_) nextClaimId_ = c.id + 1;
        }
    }

    std::vector<MatchResult> find_matches_unlocked(const Item& target) const {
        std::vector<MatchResult> matches;
        std::string opposite = (target.type == "LOST") ? "FOUND" : "LOST";

        itemsById_.for_each([&](const std::string&, const Item& candidate) {
            if (candidate.id == target.id) return;
            if (candidate.type != opposite) return;
            if (candidate.status == "RETURNED") return;

            MatchResult mr = score_pair(target, candidate);
            if (mr.score >= 50) {
                matches.push_back(mr);
            }
        });

        std::sort(matches.begin(), matches.end(), [](const MatchResult& lhs, const MatchResult& rhs) {
            if (lhs.score != rhs.score) return lhs.score > rhs.score;
            return lhs.item.id < rhs.item.id;
        });

        return matches;
    }

public:
    void load_or_seed(const std::string& dataPath) {
        std::lock_guard<std::mutex> lock(mtx_);
        dataFilePath_ = dataPath;

        std::ifstream in(dataFilePath_, std::ios::binary);
        if (in.is_open()) {
            try {
                json doc = json::parse(in);
                if (doc.is_object() && doc.contains("items") && doc["items"].is_array() &&
                    doc.contains("claims") && doc["claims"].is_array()) {
                    for (const auto& j : doc["items"]) {
                        Item item;
                        item.id = j.value("id", 0);
                        item.type = to_upper(get_str(j, "type"));
                        item.status = to_upper(get_str(j, "status"));
                        item.title = get_str(j, "title");
                        item.description = get_str(j, "description");
                        item.category = to_lower(get_str(j, "category"));
                        item.location = to_lower(get_str(j, "location"));
                        item.date = get_str(j, "date");
                        item.imageUrl = get_str(j, "imageUrl");
                        if (j.contains("keywords") && j["keywords"].is_array()) {
                            for (const auto& kw : j["keywords"]) {
                                if (kw.is_string()) item.keywords.push_back(kw.get<std::string>());
                            }
                        }
                        if (item.id > 0) {
                            itemsById_.put(std::to_string(item.id), item);
                            if (item.id >= nextItemId_) nextItemId_ = item.id + 1;
                        }
                    }

                    for (const auto& j : doc["claims"]) {
                        Claim c;
                        c.id = j.value("id", 0);
                        c.itemId = j.value("itemId", 0);
                        c.claimerName = get_str(j, "claimerName");
                        c.claimerContact = get_str(j, "claimerContact");
                        c.proof = get_str(j, "proof");
                        c.status = to_upper(get_str(j, "status"));
                        if (c.id > 0) {
                            pendingClaims_.enqueue(c);
                            if (c.id >= nextClaimId_) nextClaimId_ = c.id + 1;
                        }
                    }

                    if (doc.contains("nextItemId") && doc["nextItemId"].is_number_integer()) {
                        nextItemId_ = std::max(nextItemId_, doc["nextItemId"].get<int>());
                    }
                    if (doc.contains("nextClaimId") && doc["nextClaimId"].is_number_integer()) {
                        nextClaimId_ = std::max(nextClaimId_, doc["nextClaimId"].get<int>());
                    }
                    return;
                }
            } catch (...) {
                itemsById_.clear();
                pendingClaims_.clear();
                nextItemId_ = 1;
                nextClaimId_ = 1;
            }
        }

        seed_unlocked();
        save_to_disk_unlocked();
    }

    void seed() {
        std::lock_guard<std::mutex> lock(mtx_);
        seed_unlocked();
        save_to_disk_unlocked();
    }

    json get_stats() const {
        std::lock_guard<std::mutex> lock(mtx_);
        int lost = 0, found = 0, matched = 0, returned = 0;

        itemsById_.for_each([&](const std::string&, const Item& item) {
            if (item.type == "LOST") ++lost;
            else if (item.type == "FOUND") ++found;
            if (item.status == "MATCHED") ++matched;
            if (item.status == "RETURNED") ++returned;
        });

        return json{
            {"lost", lost},
            {"found", found},
            {"matched", matched},
            {"returned", returned},
            {"pending", static_cast<int>(pendingClaims_.size())},
            {"loadFactor", itemsById_.load_factor()}
        };
    }

    json list_items(const std::string& typeFilter,
                    const std::string& catFilter,
                    const std::string& statusFilter) const {
        std::lock_guard<std::mutex> lock(mtx_);
        std::string tf = to_upper(trim(typeFilter));
        std::string cf = to_lower(trim(catFilter));
        std::string sf = to_upper(trim(statusFilter));

        std::vector<Item> collected;
        itemsById_.for_each([&](const std::string&, const Item& item) {
            if (!tf.empty() && item.type != tf) return;
            if (!cf.empty() && item.category != cf) return;
            if (!sf.empty() && item.status != sf) return;
            collected.push_back(item);
        });

        std::sort(collected.begin(), collected.end(), [](const Item& a, const Item& b) {
            return a.id > b.id;
        });

        json arr = json::array();
        for (const auto& item : collected) {
            arr.push_back(item_to_json(item));
        }

        return json{
            {"items", arr},
            {"count", arr.size()}
        };
    }

    json search_items(const std::string& query) const {
        std::lock_guard<std::mutex> lock(mtx_);
        std::string q = to_lower(trim(query));

        std::vector<std::string> terms;
        std::istringstream iss(q);
        std::string term;
        while (iss >> term) {
            terms.push_back(term);
        }

        std::vector<Item> matched;
        itemsById_.for_each([&](const std::string&, const Item& item) {
            if (terms.empty()) {
                matched.push_back(item);
                return;
            }

            std::string hay = to_lower(
                item.title + " " + item.description + " " + item.category + " " + item.location);
            for (const auto& kw : item.keywords) {
                hay += " " + to_lower(kw);
            }

            bool all_found = true;
            for (const auto& t : terms) {
                if (hay.find(t) == std::string::npos) {
                    all_found = false;
                    break;
                }
            }
            if (all_found) {
                matched.push_back(item);
            }
        });

        std::sort(matched.begin(), matched.end(), [](const Item& a, const Item& b) {
            return a.id > b.id;
        });

        json arr = json::array();
        for (const auto& item : matched) {
            arr.push_back(item_to_json(item));
        }

        return json{
            {"items", arr},
            {"count", arr.size()}
        };
    }

    bool get_item(int id, Item& out) const {
        std::lock_guard<std::mutex> lock(mtx_);
        const Item* found = itemsById_.get(std::to_string(id));
        if (found == nullptr) return false;
        out = *found;
        return true;
    }

    bool create_item(const json& body, json& outResponse, std::string& errMsg) {
        std::string type = to_upper(trim(get_str(body, "type")));
        std::string title = trim(get_str(body, "title"));
        std::string description = trim(get_str(body, "description"));
        std::string category = to_lower(trim(get_str(body, "category")));
        std::string location = to_lower(trim(get_str(body, "location")));
        std::string date = trim(get_str(body, "date"));
        std::string contactName = trim(get_str(body, "contactName"));
        std::string contactPhone = trim(get_str(body, "contactPhone"));

        if (!is_valid_item_type(type)) {
            errMsg = "Field 'type' must be LOST or FOUND.";
            return false;
        }
        if (title.empty() || description.empty() || category.empty() ||
            location.empty() || date.empty() || contactName.empty()) {
            errMsg = "All item fields are required.";
            return false;
        }
        if (!is_digits_only(contactPhone, 8, 15)) {
            errMsg = "Field 'contactPhone' must contain 8 to 15 digits.";
            return false;
        }

        std::lock_guard<std::mutex> lock(mtx_);

        Item item;
        item.id = nextItemId_++;
        item.type = type;
        item.status = "OPEN";
        item.title = title;
        item.description = description;
        item.category = category;
        item.location = location;
        item.date = date;
        item.keywords = extract_keywords(title, description, category);

        std::string imageData = get_str(body, "imageData");
        if (!imageData.empty()) {
            std::string ext, bytes;
            if (!decode_data_url_image(imageData, ext, bytes)) {
                errMsg = "Invalid or oversized image upload (use JPEG/PNG/WebP up to 2MB).";
                return false;
            }
            std::error_code ec;
            fs::path uploadsDir = fs::path(dataFilePath_).parent_path() / "uploads";
            fs::create_directories(uploadsDir, ec);
            std::string fileName = "item_" + std::to_string(item.id) + "." + ext;
            std::ofstream imgOut(uploadsDir / fileName, std::ios::binary | std::ios::trunc);
            if (imgOut.is_open()) {
                imgOut.write(bytes.data(), static_cast<std::streamsize>(bytes.size()));
                imgOut.flush();
                if (imgOut.good()) {
                    item.imageUrl = "/uploads/" + fileName;
                }
            }
        }

        std::vector<MatchResult> matches = find_matches_unlocked(item);
        if (!matches.empty()) {
            item.status = "MATCHED";
        }

        itemsById_.put(std::to_string(item.id), item);
        save_to_disk_unlocked();

        json matchArr = json::array();
        for (const auto& m : matches) {
            matchArr.push_back(json{
                {"itemId", m.item.id},
                {"score", m.score},
                {"item", item_to_json(m.item)},
                {"reasons", m.reasons}
            });
        }

        outResponse = json{
            {"item", item_to_json(item)},
            {"matches", matchArr}
        };
        return true;
    }

    bool get_matches_for_item(int id, json& outResponse) const {
        std::lock_guard<std::mutex> lock(mtx_);
        const Item* target = itemsById_.get(std::to_string(id));
        if (target == nullptr) return false;

        std::vector<MatchResult> matches = find_matches_unlocked(*target);
        json matchArr = json::array();
        for (const auto& m : matches) {
            matchArr.push_back(json{
                {"itemId", m.item.id},
                {"score", m.score},
                {"item", item_to_json(m.item)},
                {"reasons", m.reasons}
            });
        }

        outResponse = json{
            {"itemId", id},
            {"matches", matchArr},
            {"count", matchArr.size()}
        };
        return true;
    }

    int update_item(int id, const json& body, json& outItem, std::string& errMsg) {
        std::lock_guard<std::mutex> lock(mtx_);
        Item* existing = itemsById_.get(std::to_string(id));
        if (existing == nullptr) {
            errMsg = "Item not found.";
            return 404;
        }

        if (body.contains("status") && body["status"].is_string()) {
            std::string st = to_upper(trim(body["status"].get<std::string>()));
            if (!is_valid_item_status(st)) {
                errMsg = "Invalid item status.";
                return 400;
            }
            existing->status = st;
        }
        if (body.contains("title") && body["title"].is_string()) {
            std::string val = trim(body["title"].get<std::string>());
            if (!val.empty()) existing->title = val;
        }
        if (body.contains("description") && body["description"].is_string()) {
            std::string val = trim(body["description"].get<std::string>());
            if (!val.empty()) existing->description = val;
        }
        if (body.contains("category") && body["category"].is_string()) {
            std::string val = to_lower(trim(body["category"].get<std::string>()));
            if (!val.empty()) existing->category = val;
        }
        if (body.contains("location") && body["location"].is_string()) {
            std::string val = to_lower(trim(body["location"].get<std::string>()));
            if (!val.empty()) existing->location = val;
        }
        if (body.contains("date") && body["date"].is_string()) {
            std::string val = trim(body["date"].get<std::string>());
            if (!val.empty()) existing->date = val;
        }

        existing->keywords = extract_keywords(existing->title, existing->description, existing->category);
        save_to_disk_unlocked();
        outItem = item_to_json(*existing);
        return 200;
    }

    bool delete_item(int id) {
        std::lock_guard<std::mutex> lock(mtx_);
        Item existing;
        const Item* ptr = itemsById_.get(std::to_string(id));
        if (ptr == nullptr) {
            return false;
        }
        existing = *ptr;
        itemsById_.remove(std::to_string(id));

        if (existing.imageUrl.rfind("/uploads/", 0) == 0) {
            std::error_code ec;
            std::string fileName = existing.imageUrl.substr(9);
            if (!fileName.empty() && fileName.find("..") == std::string::npos) {
                fs::remove(fs::path(dataFilePath_).parent_path() / "uploads" / fileName, ec);
            }
        }

        pendingClaims_.remove_if([id](const Claim& c) {
            return c.itemId == id;
        });
        save_to_disk_unlocked();
        return true;
    }

    int create_claim(const json& body, json& outResponse, std::string& errMsg) {
        if (!body.contains("itemId") || !body["itemId"].is_number_integer()) {
            errMsg = "Valid integer 'itemId' is required.";
            return 400;
        }

        int itemId = body["itemId"].get<int>();
        std::string claimerName = trim(get_str(body, "claimerName"));
        std::string claimerContact = trim(get_str(body, "claimerContact"));
        std::string proof = trim(get_str(body, "proof"));

        if (claimerName.empty() || proof.empty()) {
            errMsg = "claimerName and proof are required.";
            return 400;
        }
        if (!is_digits_only(claimerContact, 8, 15)) {
            errMsg = "claimerContact must contain 8 to 15 digits.";
            return 400;
        }

        std::lock_guard<std::mutex> lock(mtx_);
        const Item* target = itemsById_.get(std::to_string(itemId));
        if (target == nullptr) {
            errMsg = "Item not found.";
            return 404;
        }
        if (target->status == "CLAIMED" || target->status == "RETURNED") {
            errMsg = "This item has already been claimed or returned.";
            return 400;
        }

        Claim claim;
        claim.id = nextClaimId_++;
        claim.itemId = itemId;
        claim.claimerName = claimerName;
        claim.claimerContact = claimerContact;
        claim.proof = proof;
        claim.status = "PENDING";

        pendingClaims_.enqueue(claim);
        save_to_disk_unlocked();
        int position = static_cast<int>(pendingClaims_.size());

        outResponse = json{
            {"claim", claim_to_json(claim, position)}
        };
        return 201;
    }

    json get_pending_claims() const {
        std::lock_guard<std::mutex> lock(mtx_);
        json arr = json::array();
        int pos = 1;
        pendingClaims_.for_each([&](const Claim& c) {
            arr.push_back(claim_to_json(c, pos++));
        });
        return arr;
    }

    int process_head_claim(bool approve, json& outResponse, std::string& errMsg) {
        std::lock_guard<std::mutex> lock(mtx_);
        if (pendingClaims_.empty()) {
            errMsg = "There are no pending claims to process.";
            return 400;
        }

        Claim head = pendingClaims_.dequeue();
        head.status = approve ? "APPROVED" : "REJECTED";

        json itemSummary = nullptr;
        Item* item = itemsById_.get(std::to_string(head.itemId));
        if (item != nullptr) {
            if (approve) {
                item->status = "RETURNED";
            }
            itemSummary = json{
                {"id", item->id},
                {"status", item->status}
            };
        }

        outResponse = json{
            {"claim", {{"id", head.id}, {"status", head.status}}},
            {"item", itemSummary}
        };
        save_to_disk_unlocked();
        return 200;
    }
};

static void apply_cors(httplib::Response& res) {
    if (!res.has_header("Access-Control-Allow-Origin")) {
        res.set_header("Access-Control-Allow-Origin", "*");
    }
    if (!res.has_header("Access-Control-Allow-Methods")) {
        res.set_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    }
    if (!res.has_header("Access-Control-Allow-Headers")) {
        res.set_header("Access-Control-Allow-Headers", "Content-Type, X-Admin-Key");
    }
}

static void send_json(httplib::Response& res, int status, const json& payload) {
    res.status = status;
    res.set_content(payload.dump(), "application/json; charset=utf-8");
}

static void send_error(httplib::Response& res, int status, const std::string& message) {
    send_json(res, status, json{{"error", message}});
}

static bool check_admin_key(const httplib::Request& req, const std::string& expectedKey) {
    if (!req.has_header("X-Admin-Key")) return false;
    return req.get_header_value("X-Admin-Key") == expectedKey;
}

static std::string resolve_web_dir() {
    const std::vector<std::string> candidates = {"../web", "./web", "d:/project/web"};
    for (const auto& dir : candidates) {
        std::error_code ec;
        if (fs::exists(dir, ec) && fs::is_directory(dir, ec)) {
            return fs::weakly_canonical(dir, ec).string();
        }
    }
    return "../web";
}

static std::string resolve_data_file() {
    const char* envData = std::getenv("LOSTFOUND_DATA_FILE");
    if (envData && std::string(envData).size() > 0) {
        return std::string(envData);
    }
    std::error_code ec;
    if (fs::exists("src/main.cpp", ec) || fs::exists("include/hash_table.h", ec)) {
        return (fs::current_path(ec) / "data" / "data.json").string();
    }
    if (fs::exists("backend", ec) && fs::is_directory("backend", ec)) {
        return (fs::current_path(ec) / "backend" / "data" / "data.json").string();
    }
    if (fs::exists("web", ec) && fs::is_directory("web", ec)) {
        return (fs::current_path(ec) / "data" / "data.json").string();
    }
    return "d:/project/backend/data/data.json";
}

static int resolve_port() {
    const char* envPort = std::getenv("PORT");
    if (envPort && std::string(envPort).size() > 0) {
        try {
            int p = std::stoi(envPort);
            if (p > 0 && p <= 65535) return p;
        } catch (...) {
            // Fall back to default port 8080
        }
    }
    return 8080;
}

int main() {
    const char* envKey = std::getenv("LOSTFOUND_ADMIN_KEY");
    const std::string adminKey = (envKey && std::string(envKey).size() > 0) ? envKey : "admin123";
    const int port = resolve_port();

    const std::string dataFile = resolve_data_file();
    LostFoundStore store;
    store.load_or_seed(dataFile);

    httplib::Server svr;

    // Ensure CORS headers are attached once on every response
    svr.set_post_routing_handler([](const httplib::Request&, httplib::Response& res) {
        apply_cors(res);
        if (!res.has_header("Cache-Control")) {
            res.set_header("Cache-Control", "no-cache");
        }
    });

    // Answer CORS preflight OPTIONS requests
    svr.Options(R"(.*)", [](const httplib::Request&, httplib::Response& res) {
        res.status = 204;
    });

    // GET /api/stats
    svr.Get("/api/stats", [&](const httplib::Request&, httplib::Response& res) {
        send_json(res, 200, store.get_stats());
    });

    // GET /api/items?type=&category=&status=
    svr.Get("/api/items", [&](const httplib::Request& req, httplib::Response& res) {
        std::string type = req.has_param("type") ? req.get_param_value("type") : "";
        std::string cat = req.has_param("category") ? req.get_param_value("category") : "";
        std::string status = req.has_param("status") ? req.get_param_value("status") : "";
        send_json(res, 200, store.list_items(type, cat, status));
    });

    // GET /api/search?q=
    svr.Get("/api/search", [&](const httplib::Request& req, httplib::Response& res) {
        std::string q = req.has_param("q") ? req.get_param_value("q") : "";
        send_json(res, 200, store.search_items(q));
    });

    // POST /api/items
    svr.Post("/api/items", [&](const httplib::Request& req, httplib::Response& res) {
        json body;
        try {
            body = json::parse(req.body);
        } catch (...) {
            send_error(res, 400, "Invalid JSON request body.");
            return;
        }

        json out;
        std::string errMsg;
        if (!store.create_item(body, out, errMsg)) {
            send_error(res, 400, errMsg);
            return;
        }
        send_json(res, 201, out);
    });

    // GET /api/items/{id}/matches
    svr.Get(R"(/api/items/(\d+)/matches)", [&](const httplib::Request& req, httplib::Response& res) {
        int id = std::stoi(req.matches[1]);
        json out;
        if (!store.get_matches_for_item(id, out)) {
            send_error(res, 404, "Item not found.");
            return;
        }
        send_json(res, 200, out);
    });

    // GET /api/items/{id}
    svr.Get(R"(/api/items/(\d+))", [&](const httplib::Request& req, httplib::Response& res) {
        int id = std::stoi(req.matches[1]);
        Item item;
        if (!store.get_item(id, item)) {
            send_error(res, 404, "Item not found.");
            return;
        }
        send_json(res, 200, item_to_json(item));
    });

    // PUT /api/items/{id}
    svr.Put(R"(/api/items/(\d+))", [&](const httplib::Request& req, httplib::Response& res) {
        int id = std::stoi(req.matches[1]);
        json body;
        try {
            body = json::parse(req.body);
        } catch (...) {
            send_error(res, 400, "Invalid JSON request body.");
            return;
        }

        json outItem;
        std::string errMsg;
        int code = store.update_item(id, body, outItem, errMsg);
        if (code != 200) {
            send_error(res, code, errMsg);
            return;
        }
        send_json(res, 200, outItem);
    });

    // DELETE /api/items/{id}
    svr.Delete(R"(/api/items/(\d+))", [&](const httplib::Request& req, httplib::Response& res) {
        int id = std::stoi(req.matches[1]);
        if (!store.delete_item(id)) {
            send_error(res, 404, "Item not found.");
            return;
        }
        send_json(res, 200, json{{"deleted", true}, {"itemId", id}});
    });

    // POST /api/claims
    svr.Post("/api/claims", [&](const httplib::Request& req, httplib::Response& res) {
        json body;
        try {
            body = json::parse(req.body);
        } catch (...) {
            send_error(res, 400, "Invalid JSON request body.");
            return;
        }

        json out;
        std::string errMsg;
        int code = store.create_claim(body, out, errMsg);
        if (code != 201) {
            send_error(res, code, errMsg);
            return;
        }
        send_json(res, 201, out);
    });

    // GET /api/claims/pending (Admin)
    svr.Get("/api/claims/pending", [&](const httplib::Request& req, httplib::Response& res) {
        if (!check_admin_key(req, adminKey)) {
            send_error(res, 401, "Invalid or missing admin key.");
            return;
        }
        send_json(res, 200, store.get_pending_claims());
    });

    // POST /api/claims/process (Admin)
    svr.Post("/api/claims/process", [&](const httplib::Request& req, httplib::Response& res) {
        if (!check_admin_key(req, adminKey)) {
            send_error(res, 401, "Invalid or missing admin key.");
            return;
        }

        json body;
        try {
            body = json::parse(req.body);
        } catch (...) {
            send_error(res, 400, "Invalid JSON request body.");
            return;
        }

        if (!body.contains("approve") || !body["approve"].is_boolean()) {
            send_error(res, 400, "Boolean field 'approve' is required.");
            return;
        }

        json out;
        std::string errMsg;
        int code = store.process_head_claim(body["approve"].get<bool>(), out, errMsg);
        if (code != 200) {
            send_error(res, code, errMsg);
            return;
        }
        send_json(res, 200, out);
    });

    // Serve uploaded item photos from <dataDir>/uploads at /uploads
    const fs::path uploadsDir = fs::path(dataFile).parent_path() / "uploads";
    {
        std::error_code ec;
        fs::create_directories(uploadsDir, ec);
    }
    svr.set_mount_point("/uploads", uploadsDir.string());

    // Serve static frontend from ../web
    const std::string webDir = resolve_web_dir();
    if (!svr.set_mount_point("/", webDir)) {
        std::cerr << "Warning: could not mount static folder: " << webDir << std::endl;
    }

    std::cout << "Lost & Found C++17 server running on http://0.0.0.0:" << port << "\n";
    std::cout << "Serving static frontend from: " << webDir << "\n";
    std::cout << "Data persistence file: " << dataFile << "\n";
    std::cout << "Admin key (X-Admin-Key): " << adminKey << "\n";

    if (!svr.listen("0.0.0.0", port)) {
        std::cerr << "Failed to bind port " << port << "." << std::endl;
        return 1;
    }
    return 0;
}
