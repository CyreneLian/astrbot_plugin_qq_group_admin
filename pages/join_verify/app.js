/* 入群审核管理面板前端逻辑 */

(function () {
  "use strict";

  var bridge = window.AstrBotPluginPage;
  var toastTimer = null;

  function showToast(message) {
    var toast = document.getElementById("toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("show");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toast.classList.remove("show");
    }, 2400);
  }

  function escHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  // 拼进 onclick='...' 字符串里的值：先转义 JS 字符串，再做 HTML 转义
  function jsStr(s) {
    return String(s == null ? "" : s)
      .replace(/\\/g, "\\\\")
      .replace(/'/g, "\\'")
      .replace(/[\r\n]/g, " ");
  }

  function attrJs(s) {
    return escHtml(jsStr(s));
  }

  function unwrap(response) {
    if (
      response &&
      typeof response === "object" &&
      Object.prototype.hasOwnProperty.call(response, "ok")
    ) {
      if (!response.ok) {
        var err = new Error(response.message || "请求失败");
        if (response.code) err.code = response.code;
        throw err;
      }
      return Object.prototype.hasOwnProperty.call(response, "data")
        ? response.data
        : response;
    }
    return response;
  }

  function apiGet(path, params) {
    return bridge.apiGet(path, params || {}).then(unwrap);
  }

  function apiPost(path, body) {
    return bridge.apiPost(path, body || {}).then(unwrap);
  }

  // ===================== 黑名单管理视图 =====================

  function renderRow(user) {
    // 生成单行 HTML（供局部更新使用，保持行位置不变）
    var uid = String(user.user_id);
    var safeUid = attrJs(uid);
    var toggleText = user.blacklisted ? "解除" : "拉黑";
    var toggleCls = user.blacklisted ? "btn-success" : "btn-warn";
    var status = user.blacklisted
      ? '<span class="badge badge-danger">已拉黑</span>'
      : '<span class="badge badge-normal">正常</span>';
    var remainingText =
      user.remaining < 0 ? "不限" : user.remaining > 0 ? user.remaining : "已用完";
    return (
      "<td>" +
      escHtml(uid) +
      "</td>" +
      "<td>" +
      escHtml(user.failures) +
      "</td>" +
      "<td>" +
      remainingText +
      "</td>" +
      "<td>" +
      status +
      "</td>" +
      "<td>" +
      '<div class="btn-group">' +
      '<button class="btn btn-sm ' +
      toggleCls +
      '" id="btn-toggle-' +
      safeUid +
      '" onclick="handleToggle(\'' +
      safeUid +
      '\')">' +
      toggleText +
      "</button>" +
      '<button class="btn btn-sm btn-danger" id="btn-reset-' +
      safeUid +
      '" onclick="handleReset(\'' +
      safeUid +
      '\')">删除</button>' +
      "</div>" +
      "</td>"
    );
  }

  function updateOverview() {
    // 只刷新概览卡片（不重新排序列表）
    apiGet("overview")
      .then(function (data) {
        _maxFailures = data.max_failures != null ? data.max_failures : 0;
        document.getElementById("stat-total").textContent =
          data.total_records != null ? data.total_records : "-";
        document.getElementById("stat-blacklisted").textContent =
          data.blacklisted_count != null ? data.blacklisted_count : "-";
        document.getElementById("stat-failures").textContent =
          data.total_failures != null ? data.total_failures : "-";
        document.getElementById("stat-max").textContent =
          data.max_failures != null
            ? data.max_failures > 0
              ? data.max_failures
              : "不限"
            : "-";
      })
      .catch(function () {});
  }

  function renderUsers(users) {
    _usersCache = users || [];
    var tbody = document.getElementById("user-tbody");
    if (!tbody) return;
    if (!_usersCache.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty">暂无记录</td></tr>';
      return;
    }
    var kwEl = document.getElementById("blacklist-filter");
    var kw = (kwEl && kwEl.value ? kwEl.value : "").trim().toLowerCase();
    var list = _usersCache;
    if (kw) {
      list = _usersCache.filter(function (u) {
        return String(u.user_id).toLowerCase().indexOf(kw) >= 0;
      });
    }
    if (!list.length) {
      tbody.innerHTML =
        '<tr><td colspan="5" class="empty">没有匹配「' + escHtml(kw) + '」的用户</td></tr>';
      return;
    }
    tbody.innerHTML = "";
    list.forEach(function (u) {
      var tr = document.createElement("tr");
      tr.setAttribute("data-uid", String(u.user_id));
      tr.innerHTML = renderRow(u);
      tbody.appendChild(tr);
    });
  }

  window.applyUserFilter = function () {
    renderUsers(_usersCache);
  };

  // 顶部加载光带控制：body.is-loading 时顶部移动横线动画。
  // 计数版：多个请求并发时各自 +1/-1，全部完成才关闭，避免快的请求提前关掉光带
  var _loadingCount = 0;
  function setLoading(on) {
    if (on) {
      _loadingCount += 1;
    } else {
      _loadingCount = Math.max(0, _loadingCount - 1);
    }
    document.body.classList.toggle("is-loading", _loadingCount > 0);
  }

  function loadAll() {
    resetAllPending();
    var pending = 2;
    function allDone() { if (--pending <= 0) setLoading(false); }
    setLoading(true);
    apiGet("overview")
      .then(function (data) {
        _maxFailures = data.max_failures != null ? data.max_failures : 0;
        document.getElementById("stat-total").textContent =
          data.total_records != null ? data.total_records : "-";
        document.getElementById("stat-blacklisted").textContent =
          data.blacklisted_count != null ? data.blacklisted_count : "-";
        document.getElementById("stat-failures").textContent =
          data.total_failures != null ? data.total_failures : "-";
        document.getElementById("stat-max").textContent =
          data.max_failures != null
            ? data.max_failures > 0
              ? data.max_failures
              : "不限"
            : "-";
      })
      .catch(function (e) {
        showToast("加载概览失败：" + e.message);
      })
      .then(allDone);

    apiGet("users")
      .then(function (users) {
        renderUsers(users);
      })
      .catch(function (e) {
        var tbody = document.getElementById("user-tbody");
        if (tbody) {
          tbody.innerHTML =
            '<tr><td colspan="5" class="empty">加载失败：' +
            escHtml(e && e.message ? e.message : "未知错误") +
            "</td></tr>";
        }
        showToast("加载用户列表失败：" + (e && e.message ? e.message : "未知错误"));
      })
      .then(allDone);
  }

  var _usersCache = [];
  var _maxFailures = 0;

  function findUser(userId) {
    for (var i = 0; i < _usersCache.length; i++) {
      if (String(_usersCache[i].user_id) === String(userId)) return _usersCache[i];
    }
    return null;
  }

  function resetButtonText(buttonId) {
    var btn = document.getElementById(buttonId);
    if (btn) {
      if (buttonId === "btn-clear") btn.textContent = "清空全部失败记录";
      else if (buttonId.indexOf("btn-toggle-") === 0) {
        var uid = buttonId.replace("btn-toggle-", "");
        var u = findUser(uid);
        btn.textContent = u && u.blacklisted ? "解除" : "拉黑";
      }
      else if (buttonId.indexOf("btn-reset-") === 0) btn.textContent = "删除";
    }
  }

  function resetAllPending() {
    resetButtonText("btn-clear");
  }

  // ===== 弹窗确认机制（10 秒无操作自动关闭）=====
  var _modalCallback = null;
  var _modalTimer = null;

  function showConfirm(text, callback) {
    document.getElementById("modal-text").textContent = text;
    _modalCallback = callback;
    document.getElementById("confirm-modal").style.display = "flex";
    clearTimeout(_modalTimer);
    _modalTimer = setTimeout(function () {
      hideModal();
      showToast("操作已取消");
    }, 10000);
  }

  function hideModal() {
    clearTimeout(_modalTimer);
    _modalTimer = null;
    document.getElementById("confirm-modal").style.display = "none";
    _modalCallback = null;
  }

  document.getElementById("modal-cancel").onclick = hideModal;
  document.getElementById("modal-ok").onclick = function () {
    var cb = _modalCallback;
    hideModal();
    if (cb) cb();
  };
  document.getElementById("confirm-modal").onclick = function (e) {
    if (e.target === this) hideModal();
  };

  function doReset(userId) {
    apiPost("reset", { user_id: userId })
      .then(function (res) {
        showToast((res && res.message) || "操作成功");
        _usersCache = _usersCache.filter(function (u) {
          return String(u.user_id) !== String(userId);
        });
        var tbody = document.getElementById("user-tbody");
        if (tbody) {
          var trs = tbody.querySelectorAll("tr");
          trs.forEach(function (tr) {
            if (tr.getAttribute("data-uid") === String(userId)) tr.remove();
          });
          if (!tbody.querySelector("tr")) {
            tbody.innerHTML = '<tr><td colspan="5" class="empty">暂无记录</td></tr>';
          }
        }
        updateOverview();
      })
      .catch(function (e) {
        showToast("操作失败：" + (e && e.message ? e.message : "未知错误"));
      });
  }

  function doClear() {
    apiPost("clear", {})
      .then(function (res) {
        showToast((res && res.message) || "操作成功");
        loadAll();
      })
      .catch(function (e) {
        showToast("操作失败：" + (e && e.message ? e.message : "未知错误"));
      });
  }

  function handleToggle(userId) {
    var u = findUser(userId);
    var isBlacklist = u && u.blacklisted;
    var hint = isBlacklist
      ? "确定要将用户 " + userId + " 移出黑名单吗？"
      : "确定要将用户 " + userId + " 拉入黑名单吗？该用户会在10秒后被移出Bot拥有管理员权限的群聊";
    showConfirm(hint, function () {
      apiPost("toggle-blacklist", { user_id: userId })
        .then(function (res) {
          showToast((res && res.message) || "操作成功");
          var target = findUser(userId);
          if (target) {
            if (target.blacklisted) {
              target.blacklisted = false;
              target.remaining = _maxFailures > 0 ? 1 : -1;
            } else {
              target.blacklisted = true;
              target.remaining = 0;
            }
            var tbody = document.getElementById("user-tbody");
            if (tbody) {
              var trs = tbody.querySelectorAll("tr");
              trs.forEach(function (tr) {
                if (tr.getAttribute("data-uid") === String(userId)) {
                  tr.innerHTML = renderRow(target);
                }
              });
            }
          }
          updateOverview();
        })
        .catch(function (e) {
          showToast("操作失败：" + (e && e.message ? e.message : "未知错误"));
        });
    });
  }

  function handleReset(userId) {
    showConfirm("确定要删除用户 " + userId + " 的记录吗？", function () {
      doReset(userId);
    });
  }

  function handleClear() {
    showConfirm("确定要清空全部用户的失败记录吗？此操作不可撤销！", function () {
      doClear();
    });
  }

  function handleAddBlacklist() {
    var input = document.getElementById("input-add-user");
    var userId = (input.value || "").trim();
    if (!userId) {
      showToast("请输入要拉黑的 QQ 号");
      return;
    }
    if (!/^\d+$/.test(userId)) {
      showToast("QQ号格式不正确，请输入纯数字");
      return;
    }
    showConfirm("确定要将用户 " + userId + " 拉入黑名单吗？该用户会在10秒后被移出Bot拥有管理员权限的群聊", function () {
      apiPost("add-blacklist", { user_id: userId })
        .then(function (res) {
          showToast((res && res.message) || "操作成功");
          input.value = "";
          loadAll();
        })
        .catch(function (e) {
          showToast("操作失败：" + (e && e.message ? e.message : "未知错误"));
        });
    });
  }

  // ===== 视图切换（黑名单管理 / 入群工具管理）=====
  window.switchView = function (view) {
    document.querySelectorAll(".view").forEach(function (v) { v.style.display = "none"; });
    document.querySelectorAll(".tab-btn").forEach(function (b) { b.classList.remove("active"); });
    var target = document.querySelector(".view-" + view);
    if (target) target.style.display = "";
    var btn = document.querySelector('.tab-btn[data-view="' + view + '"]');
    if (btn) btn.classList.add("active");
    // 页面标题跟随视图：入群工具管理 ↔ 黑名单管理
    var title = document.getElementById("pageTitle");
    if (title) title.textContent = view === "tools" ? "入群工具管理" : "黑名单管理";
    // 左侧群列表仅在入群工具管理视图显示
    var layout = document.getElementById("contentLayout");
    if (layout) layout.classList.toggle("hide-sidebar", view !== "tools");
    // 切入群工具管理：同步刷新默认值 + 群列表（避免沿用过期默认值/置灰快照）；切黑名单管理：刷新黑名单数据
    if (view === "tools") {
      loadGroups(true);
    } else if (view === "blacklist") {
      loadAll();
    }
  };

  // ===================== 入群工具管理 =====================

  function roleLabel(role) {
    if (role === "owner") return { text: "群主", cls: "role-owner" };
    if (role === "admin" || role === "administrator") return { text: "管理员", cls: "role-admin" };
    if (role === "member") return { text: "成员", cls: "role-member" };
    return { text: "未知", cls: "role-unknown" };
  }

  // 归一化角色：administrator 归入 admin
  function roleOf(g) {
    var r = (g.bot_role || "").toLowerCase();
    if (r === "administrator") return "admin";
    return r || "unknown";
  }

  // 配置键显示名（覆盖项摘要 / 单项重置提示用）
  var KEY_LABELS = {
    allow_bot_admin: "Bot 超级管理员",
    allow_group_owner: "群主",
    allow_group_admin: "群管理员",
    enable_at_feature: "允许 @ 成员",
    enable_poke_reply: "戳一戳回复",
    enable_group_decrease_notice: "退群提示",
    member_allowed_tools: "普通群友可用工具",
    auto_accept_group_request: "等级达标自动同意",
    auto_reject_below_level: "等级未达自动拒绝",
    auto_accept_group_level: "QQ 等级门槛",
    auto_accept_group_whitelist: "白词列表",
    auto_accept_whitelist: "白词命中自动同意",
    auto_accept_dual_verify: "入群双重审核",
    auto_reject_dual_verify: "拒绝入群双重验证",
    auto_reject_whitelist_miss: "未命中白词自动拒绝",
    enable_join_verify: "开启人机验证",
    join_verify_timeout: "验证超时（秒）",
    join_verify_max_attempts: "最大错误次数",
    join_verify_max_failures: "拉黑阈值",
    join_verify_welcome_msg: "自定义欢迎词"
  };

  // ===== 状态 =====
  var _allGroups = [];          // 全量群列表（筛选的基准数据）
  var _sortedGroups = [];       // 当前渲染顺序（与 #groups-list 中的卡片顺序一致）
  var _cardMap = {};            // gid -> 卡片元素
  var _filters = { role: "all", state: "all", conf: "all", keyword: "" };
  var _selectedGid = null;
  var _visibleGroups = [];      // 当前筛选后可见的群（侧栏与主列表共用）
  var _selectedForBatch = {};   // gid -> true（批量操作用）
  var _expanded = {};           // gid -> true（用户手动展开的卡片；默认全部收起）
  var _failedSaves = {};        // "gid\0key" -> 错误消息（保存失败且已回滚）
  var _pendingByKey = {};       // "gid\0key" -> 进行中的保存请求数
  var _pendingSaves = 0;        // 全局进行中的保存请求数
  var _deferredRefresh = false; // 保存期间收到筛选变化 → 保存结束后补一次 applyFilters

  // 默认值加载状态：idle / loading / ready / error
  var _defaultsState = "idle";
  var _defaultsPromise = null;
  var _defaultsData = null;
  var _defaultsError = "";

  function findGroupById(gid) {
    for (var i = 0; i < _allGroups.length; i++) {
      if (String(_allGroups[i].group_id) === String(gid)) return _allGroups[i];
    }
    return null;
  }

  function cardOfGroup(gid) {
    return _cardMap[String(gid)] || null;
  }

  function overriddenKeysOf(g) {
    if (!g) return [];
    if (Array.isArray(g.overridden_keys)) {
      return g.overridden_keys.map(String);
    }
    return [];
  }

  function normalizeMultiValue(v) {
    if (Array.isArray(v)) return v.map(String);
    return String(v == null ? "" : v).split(",").map(function (x) { return x.trim(); }).filter(Boolean);
  }

  // ===== 左侧群列表（快速选择 + 筛选）=====
  function renderSidebar(groups) {
    var box = document.getElementById("sidebar-group-list");
    if (!box) return;
    var list = groups !== undefined ? groups : _visibleGroups;
    list = list || [];
    if (!_allGroups.length) {
      box.innerHTML = '<div class="sidebar-empty">暂无群聊</div>';
      return;
    }
    if (!list.length) {
      box.innerHTML = '<div class="sidebar-empty">没有符合筛选条件的群聊</div>';
      return;
    }
    box.innerHTML = list.map(function (g) {
      var gid = String(g.group_id);
      var role = roleLabel(g.bot_role);
      var name = g.group_name ? escHtml(g.group_name) : "未命名群聊";
      return (
        '<button type="button" class="side-group-item' +
        (String(_selectedGid) === gid ? " active" : "") +
        (g.blacklisted ? " is-blacklisted" : "") +
        '" data-side-gid="' + escHtml(gid) + '" onclick="selectSidebarGroup(\'' + attrJs(gid) + '\')"' +
        ' title="' + escHtml(gid + " " + (g.group_name || "")) + '">' +
        '<span class="side-group-name">' + (g.blacklisted ? "🚫 " : "") + name + "</span>" +
        '<span class="side-group-meta"><span class="side-gid">' + escHtml(gid) + "</span>" +
        '<span class="side-role ' + role.cls + '">' + role.text + "</span></span>" +
        "</button>"
      );
    }).join("");
  }

  window.selectSidebarGroup = function (gid) {
    var gidStr = String(gid);
    if (!findGroupById(gidStr)) {
      showToast("群列表里没有这个群");
      return;
    }
    _selectedGid = gidStr;
    var card = cardOfGroup(gidStr);
    if (card && card.classList.contains("is-hidden")) {
      // 当前筛选把目标群隐藏了：重置筛选让卡片重新出现
      resetFilters();
    }
    renderSidebar();
    if (!card) {
      showToast("未找到该群聊的配置卡片");
      return;
    }
    card.scrollIntoView({ behavior: "smooth", block: "start" });
    card.classList.remove("flash");
    void card.offsetWidth;
    card.classList.add("flash");
    setTimeout(function () {
      if (card) card.classList.remove("flash");
    }, 1600);
  };

  function syncFilterChips() {
    var specs = [
      ["filter-role", "role", "data-role"],
      ["filter-state", "state", "data-state"],
      ["filter-conf", "conf", "data-conf"]
    ];
    specs.forEach(function (sp) {
      var box = document.getElementById(sp[0]);
      if (!box) return;
      Array.prototype.forEach.call(box.children, function (c) {
        c.classList.toggle("active", c.getAttribute(sp[2]) === _filters[sp[1]]);
      });
    });
    var kw = document.getElementById("filter-keyword");
    if (kw && kw.value !== (_filters.keyword || "")) kw.value = _filters.keyword || "";
  }

  window.setFilter = function (dim, val, btn) {
    _filters[dim] = val;
    var group = btn && btn.parentNode;
    if (group) {
      Array.prototype.forEach.call(group.children, function (c) { c.classList.remove("active"); });
      if (btn) btn.classList.add("active");
    }
    applyFilters();
  };

  window.resetFilters = function () {
    _filters = { role: "all", state: "all", conf: "all", keyword: "" };
    syncFilterChips();
    applyFilters();
  };

  function matchesFilters(g) {
    var f = _filters;
    var r = roleOf(g);
    if (f.role === "owner" && r !== "owner") return false;
    if (f.role === "admin" && r !== "admin") return false;
    if (f.role === "member" && r !== "member") return false;
    if (f.state === "normal" && g.blacklisted) return false;
    if (f.state === "black" && !g.blacklisted) return false;
    var ov = !!(g.overridden || overriddenKeysOf(g).length);
    if (f.conf === "over" && !ov) return false;
    if (f.conf === "follow" && ov) return false;
    if (f.keyword) {
      var hay = (String(g.group_id || "") + " " + String(g.group_name || "")).toLowerCase();
      if (hay.indexOf(f.keyword) < 0) return false;
    }
    return true;
  }

  // 只切换卡片的显示/隐藏，不重建 DOM（保留编辑状态、避免筛选时整块重绘）
  window.applyFilters = function () {
    if (_pendingSaves > 0) {
      // 有保存请求进行中：等请求结束再应用筛选，避免在保存途中改变列表/隐藏正在编辑的卡片
      _deferredRefresh = true;
      return;
    }
    var kwEl = document.getElementById("filter-keyword");
    _filters.keyword = (kwEl && kwEl.value ? kwEl.value : "").trim().toLowerCase();
    var total = _sortedGroups.length;
    var visible = [];
    for (var i = 0; i < _sortedGroups.length; i++) {
      var g = _sortedGroups[i];
      var gid = String(g.group_id);
      var ok = matchesFilters(g);
      var card = _cardMap[gid];
      if (card) card.classList.toggle("is-hidden", !ok);
      if (ok) {
        visible.push(g);
      } else if (_selectedForBatch[gid]) {
        delete _selectedForBatch[gid];
        if (card) {
          var cb = card.querySelector(".sel-group");
          if (cb) cb.checked = false;
        }
      }
    }
    _visibleGroups = visible;
    renderSidebar();
    var cnt = document.getElementById("filter-count");
    if (cnt) {
      cnt.textContent = !total
        ? ""
        : visible.length === total
          ? "共 " + total + " 个群聊"
          : "已筛选 " + visible.length + " / " + total + " 个群聊";
    }
    var emptyEl = document.getElementById("filter-empty");
    if (emptyEl) emptyEl.style.display = total > 0 && !visible.length ? "" : "none";
    updateBatchBar();
  };

  // ===== 群卡片渲染 =====
  function overrideBadgeInfo(g, keys) {
    keys = keys || overriddenKeysOf(g);
    var ov = !!(g.overridden || keys.length);
    var text = ov ? (keys.length ? "已覆盖 " + keys.length + " 项" : "已覆盖") : "跟随默认";
    var title = ov && keys.length
      ? "已覆盖项：" + keys.map(function (k) { return KEY_LABELS[k] || k; }).join("、")
      : "";
    return { on: ov, text: text, title: title };
  }

  function renderCard(g) {
    var gid = String(g.group_id);
    var ovKeys = overriddenKeysOf(g);
    var ovSet = {};
    ovKeys.forEach(function (k) { ovSet[k] = true; });
    var role = roleLabel(g.bot_role);
    var canPerm = ["owner", "admin", "administrator"].indexOf(g.bot_role) !== -1;
    var cfg = g.config || {};
    var isBlacklisted = !!g.blacklisted;
    var dd = _defaultsData || {};
    var TOOL_OPTIONS = ["读取历史消息", "禁言/解禁", "踢人/拉黑", "清理潜水成员", "撤回消息", "设置/取消精华", "全体禁言", "修改群名片", "设置专属头衔", "设置/取消管理员", "修改群名称", "发布群公告", "获取群信息", "获取全员列表", "查询成员信息", "戳一戳", "@全体成员"];
    var MASTER = {
      auto_accept_group_request: "auto_accept_group_request",
      auto_reject_below_level: "auto_reject_below_level",
      auto_accept_whitelist: "auto_accept_whitelist",
      auto_reject_whitelist_miss: "auto_reject_whitelist_miss",
      auto_accept_dual_verify: "auto_accept_dual_verify",
      auto_reject_dual_verify: "auto_reject_dual_verify",
      auto_accept_group_level: "auto_accept_group_request",
      auto_accept_group_whitelist: "auto_accept_whitelist",
      enable_join_verify: "enable_join_verify",
      join_verify_timeout: "enable_join_verify",
      join_verify_max_attempts: "enable_join_verify",
      join_verify_max_failures: "enable_join_verify",
      join_verify_welcome_msg: "",
      allow_bot_admin: "", allow_group_owner: "", allow_group_admin: "",
      enable_at_feature: "enable_at_feature", enable_poke_reply: "enable_poke_reply",
      enable_group_decrease_notice: "enable_group_decrease_notice",
      member_allowed_tools: ""
    };
    var NO_PERM_KEYS = {
      allow_bot_admin: 1, allow_group_owner: 1, allow_group_admin: 1,
      enable_at_feature: 1, enable_poke_reply: 1,
      enable_group_decrease_notice: 1, member_allowed_tools: 1,
      join_verify_welcome_msg: 1
    };

    function disabledReason(key) {
      if (isBlacklisted) return "该群聊在黑名单中，插件功能已禁用";
      var m = MASTER[key];
      if (m === "") return "";
      if (!NO_PERM_KEYS[key] && !canPerm) return "Bot 在群内无管理权限，无法调节";
      // 默认值尚未成功加载：不擅自按总开关置灰，避免误判
      if (m && _defaultsState !== "ready") return "";
      if (m && !dd[m]) return "总开关未开启，需在插件配置面板开启";
      return "";
    }

    function itemClass(key, base) {
      return "cfg-item" + (base ? " " + base : "") + (ovSet[key] ? " is-overridden" : "");
    }

    function resetBtn(key) {
      return '<button type="button" class="key-reset" title="重置该项为插件默认值" onclick="resetGroupKey(\'' +
        attrJs(gid) + "','" + escHtml(key) + "')\">↺ 重置</button>";
    }

    function tipAttr(reason) {
      return reason ? ' data-tip="' + escHtml(reason) + '"' : "";
    }

    function sw(key, label) {
      var r = disabledReason(key);
      return (
        '<div class="' + itemClass(key) + '" data-key="' + escHtml(key) + '"' + tipAttr(r) + ">" +
        '<div class="cfg-item-top"><span class="cfg-label">' + escHtml(label) + "</span>" + resetBtn(key) + "</div>" +
        '<label class="cfg-switch"><input type="checkbox" data-gid="' + escHtml(gid) + '" data-key="' + escHtml(key) + '"' +
        (cfg[key] ? " checked" : "") + (r ? " disabled" : "") + "></label></div>"
      );
    }

    function num(key, hint) {
      var r = disabledReason(key);
      return (
        '<div class="' + itemClass(key) + '" data-key="' + escHtml(key) + '"' + tipAttr(r) + ">" +
        '<div class="cfg-item-top"><label>' + escHtml(hint) + "</label>" + resetBtn(key) + "</div>" +
        '<input type="number" data-gid="' + escHtml(gid) + '" data-key="' + escHtml(key) + '" value="' +
        escHtml(cfg[key] === null || cfg[key] === undefined ? "" : cfg[key]) + '"' + (r ? " disabled" : "") + "></div>"
      );
    }

    function txt(key, hint) {
      var r = disabledReason(key);
      return (
        '<div class="' + itemClass(key, "cfg-item-wide") + '" data-key="' + escHtml(key) + '"' + tipAttr(r) + ">" +
        '<div class="cfg-item-top"><label>' + escHtml(hint) + "</label>" + resetBtn(key) + "</div>" +
        '<input type="text" data-gid="' + escHtml(gid) + '" data-key="' + escHtml(key) + '" value="' +
        escHtml(cfg[key] || "") + '" placeholder="留空跟随插件默认"' + (r ? " disabled" : "") + "></div>"
      );
    }

    function toolsMulti(key) {
      var r = disabledReason(key);
      var cur = Array.isArray(cfg[key])
        ? cfg[key].map(String)
        : (cfg[key] || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean);
      var opts = (window._defaultsData && window._defaultsData.member_allowed_tools_options) || TOOL_OPTIONS;
      return (
        '<div class="' + itemClass(key, "cfg-item-wide cfg-item-multi") + '" data-key="' + escHtml(key) + '"' + tipAttr(r) + ">" +
        '<div class="cfg-item-top"><label>勾选的工具该群普通群友即可调用</label>' + resetBtn(key) + "</div>" +
        '<div class="cfg-multi-box"' + (r ? " disabled" : "") + ">" +
        opts.map(function (name) {
          var on = cur.indexOf(String(name)) >= 0;
          return (
            '<label class="cfg-multi-item"><input type="checkbox" data-gid="' + escHtml(gid) + '" data-key="' + escHtml(key) +
            '" data-multi="1" value="' + escHtml(name) + '"' + (on ? " checked" : "") + (r ? " disabled" : "") +
            "><span>" + escHtml(name) + "</span></label>"
          );
        }).join("") +
        "</div></div>"
      );
    }

    var permTip = isBlacklisted
      ? '<div class="perm-tip perm-tip-black">🚫 该群聊在黑名单中，插件的全部功能均已禁用，下方配置暂不生效。如需恢复，请在插件配置面板「群聊黑名单」分组中移出该群聊</div>'
      : (canPerm ? "" : '<div class="perm-tip">Bot 无管理权限：自动同意/拒绝入群、入群人机验证等权限项不可调节（「群聊管理与互动工具」分组与欢迎词不受此限制，仍可设置）</div>');

    var ovInfo = overrideBadgeInfo(g, ovKeys);
    var saveFlag = saveStateOf(gid);

    return (
      '<div class="group-card' + (isBlacklisted ? " is-blacklisted" : "") + '" data-gid="' + escHtml(gid) + '">' +
      '<div class="group-card-header">' +
      '<label class="sel-box" title="选择该群用于批量操作"><input type="checkbox" class="sel-group" data-gid="' + escHtml(gid) + '"' + (_selectedForBatch[gid] ? " checked" : "") + "></label>" +
      '<span class="group-id">群号 ' + escHtml(gid) + "</span>" +
      '<span class="group-name">' + escHtml(g.group_name ? g.group_name : "") + "</span>" +
      '<span class="role-badge ' + role.cls + '">' + role.text + "</span>" +
      (isBlacklisted ? '<span class="blacklist-badge" title="该群聊在黑名单中，插件的全部功能均已禁用">🚫 黑名单</span>' : "") +
      '<span class="override-badge' + (ovInfo.on ? " on" : "") + '"' + (ovInfo.title ? ' title="' + escHtml(ovInfo.title) + '"' : "") + ">" + escHtml(ovInfo.text) + "</span>" +
      '<span class="save-flag' + (saveFlag.cls ? " " + saveFlag.cls : "") + '" data-save-flag' + (saveFlag.text ? "" : ' style="display:none"') + (saveFlag.title ? ' title="' + escHtml(saveFlag.title) + '"' : "") + ">" + escHtml(saveFlag.text) + "</span>" +
      '<span class="card-head-spacer"></span>' +
      '<button type="button" class="collapse-btn" onclick="toggleCardCollapse(\'' + attrJs(gid) + '\')">展开</button>' +
      "</div>" +
      '<div class="group-card-body">' +
      permTip +
      '<div class="cfg-section-title">群聊管理与互动工具</div>' +
      '<div class="cfg-grid">' +
      sw("allow_bot_admin", "Bot 超级管理员") +
      sw("allow_group_owner", "群主") +
      sw("allow_group_admin", "群管理员") +
      sw("enable_at_feature", "允许 @ 成员") +
      sw("enable_poke_reply", "戳一戳回复") +
      sw("enable_group_decrease_notice", "退群提示") +
      "</div>" +
      '<div class="cfg-section-title">普通群友可用工具</div>' +
      toolsMulti("member_allowed_tools") +
      '<div class="cfg-section-title">自动同意入群工具</div>' +
      '<div class="cfg-grid">' +
      sw("auto_accept_group_request", "等级达标自动同意") +
      sw("auto_reject_below_level", "等级未达自动拒绝") +
      num("auto_accept_group_level", "QQ 等级门槛（0=不限）") +
      sw("auto_accept_whitelist", "白词命中自动同意") +
      sw("auto_reject_whitelist_miss", "未命中白词自动拒绝") +
      txt("auto_accept_group_whitelist", "白词列表（逗号分隔）") +
      sw("auto_accept_dual_verify", "入群双重审核") +
      sw("auto_reject_dual_verify", "拒绝入群双重验证") +
      "</div>" +
      '<div class="cfg-section-title">入群人机验证工具</div>' +
      '<div class="cfg-grid">' +
      sw("enable_join_verify", "开启人机验证") +
      num("join_verify_timeout", "验证超时（秒）") +
      num("join_verify_max_attempts", "最大错误次数") +
      num("join_verify_max_failures", "拉黑阈值（0=不限）") +
      "</div>" +
      '<div class="cfg-section-title cfg-title-tail">入群欢迎词</div>' +
      '<div class="cfg-grid cfg-grid-tail">' +
      txt("join_verify_welcome_msg", "自定义欢迎词") +
      "</div>" +
      '<div class="group-card-actions">' +
      '<button class="btn btn-sm" onclick="resetGroupConfig(\'' + attrJs(gid) + '\')"' + (isBlacklisted ? " disabled" : "") + ">重置本群为默认</button>" +
      "</div>" +
      "</div>" +
      "</div>"
    );
  }

  function compareGroups(a, b) {
    // 黑名单群沉到最后；再按 Bot 权限（群主 > 管理员 > 成员 > 未知）排
    if (!!a.blacklisted !== !!b.blacklisted) return a.blacklisted ? 1 : -1;
    function rank(r) {
      if (r === "owner") return 0;
      if (r === "admin" || r === "administrator") return 1;
      if (r === "member") return 2;
      return 3;
    }
    return rank(a.bot_role) - rank(b.bot_role);
  }

  // 重建全部群卡片（只在数据加载/刷新时调用；筛选仅切换显示隐藏）
  function buildCards() {
    var box = document.getElementById("groups-list");
    if (!box) return;
    _cardMap = {};
    _sortedGroups = [];
    if (!_allGroups.length) {
      box.innerHTML = '<div class="empty">未获取到 Bot 所在群（请确认 Bot 已加入群聊且平台正常）</div>';
      return;
    }
    var sorted = _allGroups.slice().sort(compareGroups);
    _sortedGroups = sorted;
    box.innerHTML = sorted.map(renderCard).join("");
    var cards = box.querySelectorAll(".group-card");
    Array.prototype.forEach.call(cards, function (card) {
      var gid = String(card.dataset.gid);
      _cardMap[gid] = card;
      if (!_expanded[gid]) {
        card.classList.add("collapsed");
        var btn = card.querySelector(".collapse-btn");
        if (btn) btn.textContent = "展开";
      }
      refreshCardSaveState(gid);
    });
    updateToggleAllLabel();
    // 重建后恢复尚未清除的保存失败标记
    Object.keys(_failedSaves).forEach(function (k) {
      var idx = k.indexOf("\u0000");
      if (idx > 0) refreshItemSaveState(k.slice(0, idx), k.slice(idx + 1));
    });
    // 清理已不存在群聊的残留状态
    Object.keys(_selectedForBatch).forEach(function (gid) {
      if (!_cardMap[gid]) delete _selectedForBatch[gid];
    });
    Object.keys(_expanded).forEach(function (gid) {
      if (!_cardMap[gid]) delete _expanded[gid];
    });
  }

  // ===== 插件默认值 =====
  function renderDefaultsError(msg) {
    var box = document.getElementById("defaultsPanel");
    if (!box) return;
    box.innerHTML =
      '<span class="tools-hint">默认值加载失败：' + escHtml(msg) +
      '（暂时放开总开关限制，不置灰）<button type="button" class="link-btn" onclick="refreshDefaults()">重试</button></span>';
  }

  function ensureDefaults(force) {
    if (!force && _defaultsState === "ready") return Promise.resolve(_defaultsData);
    if (!force && _defaultsPromise) return _defaultsPromise;
    var previous = _defaultsData;
    _defaultsState = "loading";
    var box = document.getElementById("defaultsPanel");
    if (box && !previous) box.innerHTML = '<span class="tools-hint">加载默认值…</span>';
    var p = apiGet("defaults").then(function (data) {
      _defaultsData = (data && data.defaults) || null;
      window._defaultsData = _defaultsData;
      _defaultsState = "ready";
      _defaultsError = "";
      renderDefaults(_defaultsData);
      return _defaultsData;
    }).catch(function (e) {
      var msg = e && e.message ? e.message : "未知错误";
      if (previous) {
        // 刷新失败：继续沿用上次成功加载的默认值
        _defaultsData = previous;
        window._defaultsData = previous;
        _defaultsState = "ready";
        showToast("刷新默认值失败：" + msg + "（继续使用上次默认值）");
        return previous;
      }
      _defaultsData = null;
      window._defaultsData = null;
      _defaultsState = "error";
      _defaultsError = msg;
      renderDefaultsError(msg);
      renderMasterTip(null);
      return null;
    }).then(function (v) {
      _defaultsPromise = null;
      return v;
    });
    _defaultsPromise = p;
    return p;
  }

  function renderDefaults(d) {
    var box = document.getElementById("defaultsPanel");
    if (!box) return;
    if (!d) { box.innerHTML = ""; return; }
    function row(k, v) { return '<div class="defs-row"><span>' + escHtml(k) + '</span><b>' + escHtml(v) + '</b></div>'; }
    function onoff(v) { return v ? "开启" : "关闭"; }
    var wl = Array.isArray(d.auto_accept_group_whitelist)
      ? d.auto_accept_group_whitelist.join("、")
      : (d.auto_accept_group_whitelist || "");
    var tools = Array.isArray(d.member_allowed_tools)
      ? d.member_allowed_tools.join("、")
      : (d.member_allowed_tools || "");
    box.innerHTML =
      '<div class="defs-group"><div class="defs-title">🛠️ 群聊管理与互动工具默认值</div>' +
      row("Bot 超级管理员", onoff(d.allow_bot_admin)) +
      row("群主", onoff(d.allow_group_owner)) +
      row("群管理员", onoff(d.allow_group_admin)) +
      row("允许 @ 成员", onoff(d.enable_at_feature)) +
      row("戳一戳回复", onoff(d.enable_poke_reply)) +
      row("退群提示", onoff(d.enable_group_decrease_notice)) +
      row("普通群友可用工具", tools ? tools : "未设置") +
      '</div><div class="defs-group"><div class="defs-title">🚪 自动同意入群工具默认值</div>' +
      row("等级达标自动同意", onoff(d.auto_accept_group_request)) +
      row("等级未达自动拒绝", onoff(d.auto_reject_below_level)) +
      row("QQ 等级门槛", (d.auto_accept_group_level || 0) > 0 ? d.auto_accept_group_level + " 级" : "0（不限）") +
      row("白词命中自动同意", onoff(d.auto_accept_whitelist)) +
      row("未命中白词自动拒绝", onoff(d.auto_reject_whitelist_miss)) +
      row("白词列表", wl ? wl : "未设置") +
      row("入群双重审核", onoff(d.auto_accept_dual_verify)) +
      row("拒绝入群双重验证", onoff(d.auto_reject_dual_verify)) +
      '</div><div class="defs-group"><div class="defs-title">🛡️ 入群人机验证工具默认值</div>' +
      row("验证", onoff(d.enable_join_verify)) +
      row("验证超时", (d.join_verify_timeout || 0) + " 秒") +
      row("最大错误次数", (d.join_verify_max_attempts || 0) + " 次") +
      row("拉黑阈值", (d.join_verify_max_failures || 0) > 0 ? d.join_verify_max_failures + " 次" : "0（不限制）") +
      row("自定义欢迎词", d.join_verify_welcome_msg ? d.join_verify_welcome_msg : "未设置") +
      "</div>";
    renderMasterTip(d);
  }

  function renderMasterTip(d) {
    var tip = document.getElementById("masterTip");
    if (!tip) return;
    if (!d) { tip.style.display = "none"; tip.innerHTML = ""; return; }
    var off = [];
    if (!d.auto_accept_group_request) off.push("等级达标自动同意");
    if (!d.auto_reject_below_level) off.push("等级未达自动拒绝");
    if (!d.auto_accept_whitelist) off.push("白词命中自动同意");
    if (!d.auto_reject_whitelist_miss) off.push("未命中白词自动拒绝");
    if (!d.auto_accept_dual_verify) off.push("入群双重审核");
    if (!d.auto_reject_dual_verify) off.push("拒绝入群双重验证");
    if (!d.enable_join_verify) off.push("入群人机验证");
    if (!d.enable_at_feature) off.push("@ 成员功能");
    if (!d.enable_poke_reply) off.push("戳一戳回复");
    if (!d.enable_group_decrease_notice) off.push("退群提示");
    if (!off.length) { tip.style.display = "none"; tip.innerHTML = ""; return; }
    tip.style.display = "";
    tip.innerHTML = '⚠️ 总开关未开启：' + escHtml(off.join("、")) + "——对应设置不可调节，请前往 AstrBot 插件配置面板「群聊管理与互动工具 / 自动同意入群工具 / 入群人机验证工具」分组开启";
  }

  function loadGroups(forceDefaults) {
    var box = document.getElementById("groups-list");
    if (box && !_sortedGroups.length) box.innerHTML = "加载中...";
    setLoading(true);
    var pDefaults = ensureDefaults(!!forceDefaults);
    var pGroups = apiGet("groups");
    Promise.all([pGroups, pDefaults]).then(function (res) {
      _allGroups = res[0] || [];
      buildCards();
      applyFilters();
    }).catch(function (e) {
      var msg = e && e.message ? e.message : "未知错误";
      if (!_sortedGroups.length && box) {
        box.innerHTML = '<div class="empty">加载群列表失败：' + escHtml(msg) + "</div>";
      }
      showToast("加载群列表失败：" + msg);
    }).then(function () {
      setLoading(false);
    });
  }

  window.refreshDefaults = function () {
    loadGroups(true);
  };

  // ===== 已覆盖状态 / 卡片徽章 =====
  function applyOverriddenVisual(gid) {
    gid = String(gid);
    var g = findGroupById(gid);
    var card = cardOfGroup(gid);
    if (!g || !card) return;
    var keys = overriddenKeysOf(g);
    var set = {};
    keys.forEach(function (k) { set[k] = true; });
    card.querySelectorAll(".cfg-item[data-key]").forEach(function (item) {
      item.classList.toggle("is-overridden", !!set[item.getAttribute("data-key")]);
    });
    var badge = card.querySelector(".override-badge");
    if (badge) {
      var info = overrideBadgeInfo(g, keys);
      badge.textContent = info.text;
      badge.classList.toggle("on", info.on);
      if (info.title) badge.title = info.title; else badge.removeAttribute("title");
    }
  }

  function updateOverrideBadge(gid, resp) {
    gid = String(gid);
    var g = findGroupById(gid);
    if (!g) return;
    if (resp && Array.isArray(resp.overridden_keys)) {
      g.overridden_keys = resp.overridden_keys.map(String);
    }
    if (resp && typeof resp.overridden === "boolean") {
      g.overridden = resp.overridden;
    } else if (resp && Array.isArray(resp.overridden_keys)) {
      g.overridden = g.overridden_keys.length > 0;
    }
    applyOverriddenVisual(gid);
    // 当前筛选维度涉及 overridden（已覆盖 / 跟随默认）时，归属可能已变化 → 重算可见性
    if (_filters.conf !== "all") applyFilters();
  }

  // ===== 保存状态与失败回滚 =====
  function failedKey(gid, key) {
    return String(gid) + "\u0000" + key;
  }

  function saveStateOf(gid) {
    gid = String(gid);
    var prefix = gid + "\u0000";
    var pending = 0;
    var failed = [];
    Object.keys(_pendingByKey).forEach(function (k) {
      if (k.indexOf(prefix) === 0 && _pendingByKey[k] > 0) pending += _pendingByKey[k];
    });
    Object.keys(_failedSaves).forEach(function (k) {
      if (k.indexOf(prefix) === 0) failed.push(_failedSaves[k]);
    });
    if (pending > 0) return { cls: "saving", text: "保存中…", title: "" };
    if (failed.length) {
      return { cls: "failed", text: "保存失败（已恢复）", title: failed.join("；") };
    }
    return { cls: "", text: "", title: "" };
  }

  function refreshCardSaveState(gid) {
    gid = String(gid);
    var card = cardOfGroup(gid);
    if (!card) return;
    var flag = card.querySelector("[data-save-flag]");
    if (!flag) return;
    var st = saveStateOf(gid);
    flag.className = "save-flag" + (st.cls ? " " + st.cls : "");
    flag.textContent = st.text;
    if (st.title) flag.title = st.title; else flag.removeAttribute("title");
    flag.style.display = st.text ? "" : "none";
  }

  function refreshItemSaveState(gid, key) {
    var card = cardOfGroup(gid);
    if (!card) return;
    var item = card.querySelector('.cfg-item[data-key="' + key + '"]');
    if (!item) return;
    var k = failedKey(gid, key);
    var pending = (_pendingByKey[k] || 0) > 0;
    var failedMsg = _failedSaves[k];
    item.classList.toggle("is-saving", pending);
    item.classList.toggle("is-save-failed", !pending && !!failedMsg);
    if (!pending && failedMsg) {
      item.title = "保存失败：" + failedMsg + "（已恢复原值）";
    } else if (item.title && item.title.indexOf("保存失败：") === 0) {
      item.removeAttribute("title");
    }
  }

  function markSaveStart(gid, key) {
    var k = failedKey(gid, key);
    delete _failedSaves[k];
    _pendingByKey[k] = (_pendingByKey[k] || 0) + 1;
    _pendingSaves += 1;
    refreshItemSaveState(gid, key);
    refreshCardSaveState(gid);
  }

  function markSaveEnd(gid, key, ok, msg) {
    var k = failedKey(gid, key);
    _pendingByKey[k] = Math.max(0, (_pendingByKey[k] || 0) - 1);
    if (_pendingByKey[k] === 0) delete _pendingByKey[k];
    _pendingSaves = Math.max(0, _pendingSaves - 1);
    if (ok) delete _failedSaves[k];
    else _failedSaves[k] = msg || "保存失败";
    refreshItemSaveState(gid, key);
    refreshCardSaveState(gid);
    if (_pendingSaves === 0 && _deferredRefresh) {
      _deferredRefresh = false;
      applyFilters();
    }
  }

  function clearGroupFailed(gid) {
    gid = String(gid);
    var prefix = gid + "\u0000";
    Object.keys(_failedSaves).forEach(function (k) {
      if (k.indexOf(prefix) === 0) delete _failedSaves[k];
    });
    var card = cardOfGroup(gid);
    if (card) {
      card.querySelectorAll(".cfg-item.is-save-failed").forEach(function (item) {
        item.classList.remove("is-save-failed");
        if (item.title && item.title.indexOf("保存失败：") === 0) item.removeAttribute("title");
      });
    }
    refreshCardSaveState(gid);
  }

  function rememberSavedValue(gid, key, value) {
    var g = findGroupById(gid);
    if (!g) return;
    if (!g.config || typeof g.config !== "object") g.config = {};
    g.config[key] = value;
  }

  function setGroupControlValue(gid, key, value) {
    var card = cardOfGroup(gid);
    if (!card) return;
    var inputs = card.querySelectorAll('input[data-key="' + key + '"]');
    if (!inputs.length) return;
    if (inputs[0].dataset && inputs[0].dataset.multi) {
      var picked = normalizeMultiValue(value);
      inputs.forEach(function (el) { el.checked = picked.indexOf(el.value) >= 0; });
      return;
    }
    var el = inputs[0];
    if (el.type === "checkbox") el.checked = !!value;
    else el.value = (value === null || value === undefined) ? "" : value;
  }

  function revertGroupControl(gid, key) {
    var g = findGroupById(gid);
    var prev = g && g.config ? g.config[key] : undefined;
    setGroupControlValue(gid, key, prev);
  }

  function applyWholeCardConfig(card, gid, cfg) {
    card.querySelectorAll("input[data-key]").forEach(function (el) {
      var key = el.dataset.key;
      var v = cfg[key];
      if (el.dataset.multi) {
        var picked = normalizeMultiValue(v);
        el.checked = picked.indexOf(el.value) >= 0;
        return;
      }
      if (el.type === "checkbox") el.checked = !!v;
      else el.value = (v === null || v === undefined) ? "" : v;
    });
  }

  // 保存单键覆盖（change 即保存；空值 = 取消覆盖跟随默认）
  window.saveGroupConfig = function (gid, key, value) {
    gid = String(gid);
    var card = cardOfGroup(gid);
    var body;
    var remembered;
    var multiInputs = card ? card.querySelectorAll('input[data-key="' + key + '"][data-multi]') : [];
    if (multiInputs.length) {
      var picked = [];
      multiInputs.forEach(function (el) { if (el.checked) picked.push(el.value); });
      body = { group_id: gid, key: key, value: picked };
      remembered = picked;
    } else {
      body = { group_id: gid, key: key, value: value };
      remembered = value;
    }
    markSaveStart(gid, key);
    apiPost("group-config", body)
      .then(function (resp) {
        rememberSavedValue(gid, key, remembered);
        updateOverrideBadge(gid, resp);
        markSaveEnd(gid, key, true);
        showToast("已保存");
      })
      .catch(function (e) {
        revertGroupControl(gid, key);
        var msg = e && e.message ? e.message : "保存失败";
        markSaveEnd(gid, key, false, msg);
        showToast("保存失败：" + msg + "（已恢复原值）");
      });
  };

  window.resetGroupConfig = function (gid) {
    gid = String(gid);
    apiPost("group-config-reset", { group_id: gid })
      .then(function (resp) {
        showToast("已重置为插件默认值");
        clearGroupFailed(gid);
        var card = cardOfGroup(gid);
        if (card) {
          if (resp && resp.config) applyWholeCardConfig(card, gid, resp.config);
          card.classList.remove("refreshing");
          void card.offsetWidth;
          card.classList.add("refreshing");
        }
        var g = findGroupById(gid);
        if (g) {
          g.overridden = false;
          g.overridden_keys = [];
          if (resp && resp.config) g.config = resp.config;
        }
        applyOverriddenVisual(gid);
        if (_filters.conf !== "all") applyFilters();
      })
      .catch(function (e) { showToast("重置失败：" + (e && e.message ? e.message : e)); });
  };

  // 单项重置为插件默认值
  window.resetGroupKey = function (gid, key) {
    gid = String(gid);
    apiPost("group-config-reset", { group_id: gid, key: key })
      .then(function (resp) {
        var v = resp && resp.config ? resp.config[key] : undefined;
        setGroupControlValue(gid, key, v);
        var g = findGroupById(gid);
        if (g && resp && resp.config) {
          if (!g.config || typeof g.config !== "object") g.config = {};
          g.config[key] = v;
        }
        delete _failedSaves[failedKey(gid, key)];
        refreshItemSaveState(gid, key);
        refreshCardSaveState(gid);
        updateOverrideBadge(gid, resp);
        showToast("已重置「" + (KEY_LABELS[key] || key) + "」为默认值");
      })
      .catch(function (e) { showToast("重置失败：" + (e && e.message ? e.message : e)); });
  };

  // ===== 卡片折叠 =====
  window.toggleCardCollapse = function (gid) {
    gid = String(gid);
    var card = cardOfGroup(gid);
    if (!card) return;
    var collapsed = card.classList.toggle("collapsed");
    if (collapsed) delete _expanded[gid]; else _expanded[gid] = true;
    var btn = card.querySelector(".collapse-btn");
    if (btn) btn.textContent = collapsed ? "展开" : "收起";
    updateToggleAllLabel();
  };

  function updateToggleAllLabel() {
    var allBtn = document.getElementById("btn-toggle-all-cards");
    if (!allBtn) return;
    var cards = _sortedGroups
      .map(function (g) { return cardOfGroup(String(g.group_id)); })
      .filter(function (c) { return c && !c.classList.contains("is-hidden"); });
    if (!cards.length) { allBtn.textContent = "全部展开"; return; }
    var anyExpanded = cards.some(function (c) { return !c.classList.contains("collapsed"); });
    allBtn.textContent = anyExpanded ? "全部收起" : "全部展开";
  }

  window.toggleAllCards = function () {
    var cards = _sortedGroups
      .map(function (g) { return cardOfGroup(String(g.group_id)); })
      .filter(function (c) { return c && !c.classList.contains("is-hidden"); });
    if (!cards.length) return;
    var anyExpanded = cards.some(function (c) { return !c.classList.contains("collapsed"); });
    cards.forEach(function (c) {
      var gid = String(c.dataset.gid);
      if (anyExpanded) {
        c.classList.add("collapsed");
        delete _expanded[gid];
      } else {
        c.classList.remove("collapsed");
        _expanded[gid] = true;
      }
      var btn = c.querySelector(".collapse-btn");
      if (btn) btn.textContent = anyExpanded ? "展开" : "收起";
    });
    updateToggleAllLabel();
  };

  // ===== 批量操作（多选复制配置 / 批量重置） =====
  function selectedGroupIds() {
    var ids = [];
    _sortedGroups.forEach(function (g) {
      var gid = String(g.group_id);
      if (_selectedForBatch[gid]) ids.push(gid);
    });
    return ids;
  }

  function updateBatchBar() {
    var bar = document.getElementById("batchBar");
    if (!bar) return;
    var ids = selectedGroupIds();
    bar.style.display = ids.length ? "" : "none";
    var info = document.getElementById("batchInfo");
    if (info) {
      info.textContent = ids.length
        ? "已选 " + ids.length + " 个群聊" + (ids.length >= 2 ? "（首个作为模板：" + ids[0] + "）" : "")
        : "";
    }
    var bCopy = document.getElementById("btn-batch-copy");
    if (bCopy) bCopy.disabled = ids.length < 2;
    var bReset = document.getElementById("btn-batch-reset");
    if (bReset) bReset.disabled = ids.length < 1;
  }

  window.clearSelection = function () {
    _selectedForBatch = {};
    document.querySelectorAll(".sel-group").forEach(function (cb) { cb.checked = false; });
    updateBatchBar();
  };

  window.batchCopyFromFirst = function () {
    var ids = selectedGroupIds();
    if (ids.length < 2) {
      showToast("请至少选择 2 个群聊（按列表顺序首个作为模板）");
      return;
    }
    var src = ids[0];
    var targets = ids.slice(1);
    showConfirm(
      "确定将群 " + src + " 的覆盖配置复制到其余 " + targets.length + " 个所选群聊吗？\n目标群原有覆盖配置将被替换（模板群未覆盖的项在目标群也会恢复为跟随默认）。",
      function () {
        setLoading(true);
        apiPost("group-config-copy", { source_group_id: src, target_group_ids: targets })
          .then(function (resp) {
            showToast((resp && resp.message) || ("已复制到 " + targets.length + " 个群聊"));
            clearSelection();
            loadGroups(false);
          })
          .catch(function (e) {
            showToast("复制失败：" + (e && e.message ? e.message : e));
          })
          .then(function () { setLoading(false); });
      }
    );
  };

  window.batchResetSelected = function () {
    var ids = selectedGroupIds();
    if (!ids.length) {
      showToast("请先选择要重置的群聊");
      return;
    }
    showConfirm("确定将所选 " + ids.length + " 个群聊的配置全部重置为插件默认值吗？", function () {
      setLoading(true);
      apiPost("group-config-reset", { group_ids: ids })
        .then(function (resp) {
          showToast((resp && resp.message) || "已重置所选群聊");
          clearSelection();
          loadGroups(false);
        })
        .catch(function (e) {
          showToast("重置失败：" + (e && e.message ? e.message : e));
        })
        .then(function () { setLoading(false); });
    });
  };

  // ===== 侧栏收起 / 展开 =====
  window.toggleSidebar = function () {
    var sb = document.getElementById("groupSidebar");
    if (!sb) return;
    var collapsed = sb.classList.toggle("collapsed");
    try { localStorage.setItem("qga_sidebar_collapsed", collapsed ? "1" : "0"); } catch (e) {}
  };

  function restoreSidebarState() {
    var sb = document.getElementById("groupSidebar");
    if (!sb) return;
    try {
      if (localStorage.getItem("qga_sidebar_collapsed") === "1") sb.classList.add("collapsed");
    } catch (e) {}
  }

  // ===== 事件委托：开关/输入变更即保存；批量选择框 =====
  document.addEventListener("change", function (e) {
    var el = e.target;
    if (!el || !el.dataset) return;
    if (el.classList && el.classList.contains("sel-group")) {
      var sgid = String(el.dataset.gid || "");
      if (!sgid) return;
      if (el.checked) _selectedForBatch[sgid] = true; else delete _selectedForBatch[sgid];
      updateBatchBar();
      return;
    }
    if (el.dataset.multi) {
      var mgid = el.dataset.gid, mkey = el.dataset.key;
      if (mgid && mkey) saveGroupConfig(mgid, mkey, null);
      return;
    }
    if (!el.dataset.key) return;
    var gid = el.dataset.gid;
    var key = el.dataset.key;
    if (!gid || !key) return;
    var val = el.type === "checkbox" ? el.checked : el.value;
    saveGroupConfig(gid, key, val);
  });

  // 暴露给全局（供 HTML onclick 使用）
  window.handleReset = handleReset;
  window.handleToggle = handleToggle;
  window.handleAddBlacklist = handleAddBlacklist;
  window.handleClear = handleClear;
  window.loadAll = loadAll;
  window.loadGroups = loadGroups;

  // 等 bridge 就绪后初始化
  function init() {
    restoreSidebarState();
    loadAll();
    loadGroups(false);
  }
  if (bridge && typeof bridge.ready === "function") {
    bridge.ready().then(init);
  } else {
    window.addEventListener("DOMContentLoaded", init);
  }
})();
