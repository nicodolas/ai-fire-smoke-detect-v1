import express from "express";
import { verifyToken } from "../middlewares/auth.js";
import admin from "../firebase/admin.js";

const router = express.Router();

/* =====================================================
   MIDDLEWARE: Cho phép worker gọi bằng x-worker-secret
===================================================== */
router.use((req, res, next) => {
  const workerSecret = req.headers["x-worker-secret"];

  // Worker gọi → bypass verifyToken
  if (workerSecret && workerSecret === process.env.WORKER_SECRET) {
    req.isWorker = true;
    return next();
  }

  // User gọi → verify Firebase token
  verifyToken(req, res, next);
});

/* =====================================================
   1) LẤY ALERTS CỦA USER
===================================================== */
router.get("/", async (req, res) => {
  try {
    const snapshot = await admin.firestore
      .collection("users")
      .doc(req.uid)
      .collection("alerts")
      .orderBy("timestamp", "desc")
      .get();

    const alerts = snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));

    res.json(alerts);
  } catch (err) {
    console.error(err);
    res.status(500).send("Error fetching alerts");
  }
});

/* =====================================================
   2) TẠO ALERT + GỬI FCM
===================================================== */
router.post("/", async (req, res) => {
  const { cameraId, cameraName, type, location, imageUrl } = req.body;

  if (!cameraId || !type) {
    return res.status(400).json({ error: "Missing required fields" });
  }

  try {
    const db = admin.firestore;

    console.log("📌 Nhận alert từ camera:", cameraId);

    // Tìm tất cả user có cameraId này
    const usersSnap = await db.collection("users").get();
    const matchedUsers = [];

    for (const userDoc of usersSnap.docs) {
      const camDoc = await userDoc.ref
        .collection("cameras")
        .doc(cameraId)
        .get();

      if (camDoc.exists) {
        const data = userDoc.data();
        matchedUsers.push({
          uid: userDoc.id,
          fcmToken: data.fcmToken || null,
        });
      }
    }

    if (matchedUsers.length === 0) {
      console.log("⚠️ Không ai sở hữu camera này");
      return res
        .status(200)
        .json({ message: "Không có user nào có camera này." });
    }

    // Gửi alert cho từng người
    const alertPromises = matchedUsers.map(async (user) => {
      const alertRef = await db
        .collection("users")
        .doc(user.uid)
        .collection("alerts")
        .add({
          cameraId,
          cameraName,
          location,
          type,
          imageUrl,
          status: "visible",
          isRead: false,
          timestamp: new Date(),
        });

      // Nếu không có FCM token → chỉ lưu alert
      if (!user.fcmToken || user.fcmToken.length < 30) {
        console.log(`⚠️ Token trống hoặc sai → skip user ${user.uid}`);
        return alertRef.id;
      }

      // Thử gửi FCM
      const message = {
        notification: {
          title: `🔥 Cảnh báo ${type === "fire" ? "cháy" : "khói"}`,
          body: `Camera ${cameraName} tại ${location} phát hiện ${type}`,
        },
        data: {
          alertId: alertRef.id,
          cameraId,
          cameraName,
          type,
          location,
          imageUrl,
        },
        token: user.fcmToken,
      };

      try {
        await admin.messaging().send(message);
      } catch (err) {
        console.error("❌ Lỗi FCM:", err.message);

        // Token chết → xóa khỏi Firestore
        if (err.code === "messaging/registration-token-not-registered") {
          await db.collection("users").doc(user.uid).update({ fcmToken: null });
          console.log("🔥 Token chết → xoá:", user.uid);
        }
      }

      return alertRef.id;
    });

    const results = await Promise.allSettled(alertPromises);
    const successCount = results.filter((r) => r.status === "fulfilled").length;

    return res.status(200).json({
      message: "Gửi cảnh báo thành công",
      sentTo: successCount,
    });
  } catch (err) {
    console.error("❌ Lỗi xử lý alert:", err);
    res.status(500).json({ error: "Lỗi xử lý alert" });
  }
});

/* =====================================================
   3) XOÁ MỀM 1 ALERT
===================================================== */
router.patch("/:id", async (req, res) => {
  const alertId = req.params.id;

  try {
    const alertRef = admin.firestore
      .collection("users")
      .doc(req.uid)
      .collection("alerts")
      .doc(alertId);

    await alertRef.update({ status: "disabled" });

    res.json({ message: "Alert disabled successfully" });
  } catch (err) {
    console.error(err);
    res.status(500).send("Error disabling alert");
  }
});

/* =====================================================
   4) XOÁ MỀM NHIỀU ALERT
===================================================== */
router.patch("/", async (req, res) => {
  const { alertIds } = req.body;

  if (!Array.isArray(alertIds) || alertIds.length === 0) {
    return res
      .status(400)
      .json({ error: "alertIds must be a non-empty array" });
  }

  try {
    const batch = admin.firestore.batch();
    const alertsRef = admin.firestore
      .collection("users")
      .doc(req.uid)
      .collection("alerts");

    alertIds.forEach((id) => {
      const docRef = alertsRef.doc(id);
      batch.update(docRef, { status: "disabled" });
    });

    await batch.commit();

    res.json({ message: `Disabled ${alertIds.length} alerts successfully` });
  } catch (err) {
    console.error(err);
    res.status(500).send("Error disabling alerts");
  }
});

export default router;
