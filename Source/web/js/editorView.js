/** Tab 3: Trình chỉnh sửa bảng dữ liệu đơn hàng kết nối kiểm tra biên Python. */

import { escapeHtml, saveOrdersCsv } from "./api.js?v=3";

export function createEditorView(state, onApplyOrders, onResetSample, nextUniqueOrderId) {
  const tbody = document.getElementById("dataEditorBody");
  const errBox = document.getElementById("editorErrorBox");

  function showError(messages) {
    if (!messages || !messages.length) {
      errBox.classList.add("hidden");
      errBox.innerHTML = "";
      return;
    }
    errBox.innerHTML = `<b>Phát hiện ${messages.length} lỗi dữ liệu:</b> ` + messages.map(escapeHtml).join(" · ");
    errBox.classList.remove("hidden");
  }

  function render() {
    tbody.innerHTML = state.orders.map((o, idx) => `
      <tr data-row="${idx}">
        <td><input data-field="id" class="mono" value="${escapeHtml(o.id)}" /></td>
        <td><input data-field="address" value="${escapeHtml(o.address)}" /></td>
        <td><input data-field="start" class="mono" value="${escapeHtml(o.start)}" /></td>
        <td><input data-field="end" class="mono" value="${escapeHtml(o.end)}" /></td>
        <td><input data-field="lat" class="mono" value="${escapeHtml(o.lat)}" /></td>
        <td><input data-field="lon" class="mono" value="${escapeHtml(o.lon)}" /></td>
        <td class="center"><button type="button" data-del="${idx}" class="del-btn" title="Xóa dòng">×</button></td>
      </tr>`).join("");

    tbody.querySelectorAll("button[data-del]").forEach(btn => {
      btn.addEventListener("click", () => {
        if (state.orders.length <= 1) {
          showError(["Cần giữ tối thiểu 1 đơn hàng trong danh sách."]);
          return;
        }
        state.orders = collectRows();
        state.orders.splice(Number(btn.dataset.del), 1);
        showError([]);
        render();
      });
    });
  }

  function collectRows() {
    return Array.from(tbody.querySelectorAll("tr")).map(tr => {
      const obj = {};
      tr.querySelectorAll("input[data-field]").forEach(inp => {
        obj[inp.dataset.field] = inp.value.trim();
      });
      return obj;
    });
  }

  document.getElementById("editorAddRowBtn").addEventListener("click", () => {
    const cur = collectRows();
    const nextId = nextUniqueOrderId ? nextUniqueOrderId(cur) : `DH${String(cur.length + 1).padStart(2, "0")}`;
    cur.push({
      id: nextId,
      address: "Điểm giao mới, Q1",
      start: "09:00",
      end: "09:30",
      lat: "10.7750",
      lon: "106.7000",
    });
    state.orders = cur;
    render();
  });

  document.getElementById("editorResetBtn").addEventListener("click", async () => {
    showError([]);
    await onResetSample();
  });

  document.getElementById("editorApplyBtn").addEventListener("click", async () => {
    const rows = collectRows();
    try {
      showError([]);
      await onApplyOrders(rows);
    } catch (err) {
      showError(err.errors || [err.message]);
    }
  });

  document.getElementById("editorSaveCsvBtn").addEventListener("click", async () => {
    const rows = collectRows();
    try {
      showError([]);
      await saveOrdersCsv(rows);
      await onApplyOrders(rows);
      errBox.style.borderColor = "var(--success)";
      errBox.style.color = "var(--success)";
      errBox.textContent = `Đã lưu ${rows.length} đơn xuống Source/data/orders_hcm_small.csv!`;
      errBox.classList.remove("hidden");
      setTimeout(() => {
        errBox.style.borderColor = "";
        errBox.style.color = "";
        errBox.classList.add("hidden");
      }, 2400);
    } catch (err) {
      errBox.style.borderColor = "";
      errBox.style.color = "";
      showError(err.errors || [err.message]);
    }
  });

  return { render, showError };
}
