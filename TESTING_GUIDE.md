# 🧪 COMPLETE TESTING GUIDE: Past Analysis History Cards Fix

## Overview
This guide provides step-by-step instructions to verify that Past Analysis History Cards display correctly when data exists in the database.

---

## ✅ PRE-REQUISITES

- [ ] Backend running: `python manage.py runserver 1200`
- [ ] Frontend running: `npm run dev`
- [ ] Browser DevTools accessible (F12)
- [ ] Logged in as SUPER_ADMIN or STAFF user
- [ ] Database is clean (optional, but recommended: `python manage.py flush`)

---

## 🚀 PHASE 1: BACKEND VERIFICATION

### Step 1.1: Check Backend is Running
```bash
# Terminal 1
cd backend
python manage.py runserver 1200
```

**Expected Output:**
```
Starting development server at http://127.0.0.1:1200/
System check identified no issues (0 silenced).
```

### Step 1.2: Verify Database is Empty (Baseline)
```bash
# Terminal 2
cd backend
python manage.py shell

>>> from ingestion.models import DataCleanerRun
>>> DataCleanerRun.objects.count()
0  # Should be zero at start
>>> exit()
```

### Step 1.3: Check Upload Endpoint Exists
```bash
# Terminal 2 (or any terminal with curl/PowerShell)
curl -i http://localhost:1200/api/ingestion/uploads-list/
# Should return 401 Unauthorized (because no token)
# This confirms endpoint exists ✓
```

---

## 🎨 PHASE 2: FRONTEND UPLOAD TEST

### Step 2.1: Open Frontend in Browser
```
http://localhost:5173
```

### Step 2.2: Navigate to Data Cleaner
- Click **Data & Designs** → **Data Cleaner**
- You should see an empty sheet builder

### Step 2.3: Create Test Sheet
1. Click **New Sheet** button
2. Enter sheet name: `Test Sales Data`
3. Add columns:
   - Column 1: `product` (text)
   - Column 2: `sales` (number)
   - Column 3: `date` (text)

### Step 2.4: Add Sample Data
Click **Add Row** and enter:
```
Row 1: product="Widget A", sales=150, date="2026-04-01"
Row 2: product="Widget B", sales=200, date="2026-04-02"
Row 3: product="Widget C", sales=175, date="2026-04-03"
```

### Step 2.5: OPEN BROWSER CONSOLE (F12)
Before publishing, open DevTools:
- Press **F12**
- Click **Console** tab
- Look for logs that start with 📤 📝 ✅

### Step 2.6: Click PUBLISH Button

**Watch for these console logs:**
```
📤 Uploading sheet to /ingestion/upload/
   fileName: "Test_Sales_Data"
   rowCount: 3

✅ Upload successful! uploadId: 1

📌 Pinning upload analysis for: 1
```

### Step 2.7: Verify Backend Log
Check backend terminal (Terminal 1) for these logs:
```
🚀 FileUploadView.post() called by user=1, file=<InMemoryUploadedFile>
📖 Rapid Ingestion: Reading Test_Sales_Data.json (245 bytes)
✅ Processed file: 3 columns, 3 records
💾 Created DataCleanerRun id=1 for user=1
✅ Created DataCleanerRunPayload for upload id=1
✅ Upload complete: id=1, returning response
[timestamp] "POST /api/ingestion/upload/ HTTP/1.1" 200
```

> **If you DON'T see these logs**, the upload failed. Check error message in browser console.

### Step 2.8: Verify Database Now Has Record
```bash
# Terminal 2
python manage.py shell

>>> from ingestion.models import DataCleanerRun
>>> DataCleanerRun.objects.count()
1  # Should be 1 now! ✓

>>> upload = DataCleanerRun.objects.first()
>>> upload.uploaded_sheet_name
'Test_Sales_Data.json'
>>> upload.analysis_status
'PENDING'
>>> upload.uploaded_by.username
'Purva21'  # Your username
```

If you see this, the upload worked! ✅

---

## 📊 PHASE 3: HISTORY RENDERING TEST

### Step 3.1: Navigate to Past Results
- Click **Main Tools** → **Past Results**
- URL should be: `http://localhost:5173/audit`

### Step 3.2: Verify History Card Appears
**Expected:**
- Card showing your test sheet
- Title: "Test_Sales_Data.json"
- Status badge (showing PENDING or similar)
- With values like: Predicted: 0, Actual: 0, Accuracy: 0

**NOT Expected:**
- Empty state message "No upload history found yet"
- Console errors
- 404 responses to `/api/ingestion/uploads-list/`

### Step 3.3: Check Console Logs
Look for logs like:
```
🔄 fetchAuditData started with selectedUploadId: null

📡 Fetching /ingestion/uploads-list/...

📝 Raw response from uploads-list: [
  {
    id: 1,
    file_name: "Test_Sales_Data.json",
    analysis_status: "PENDING",
    ...
  }
]

✅ Normalized uploads (after uploads-list): 1 items

📊 Final history to display: 1 items, source: uploads-list
```

### Step 3.4: Click on History Card
- Card should expand or navigate to details view
- Should show upload metadata
- Should show any analysis data available

---

## 🧮 PHASE 4: MULTI-UPLOAD TEST

### Step 4.1: Create Another Sheet
Go back to Data Cleaner → Create **Second Test Sheet**
- Name: `Inventory Data`
- Columns: `item`, `count`, `location`
- Add 2 rows of sample data

### Step 4.2: Publish Second Sheet
- Repeat Phase 2.5-2.8
- Check database: should now have 2 DataCleanerRun records

### Step 4.3: Verify Past Results Shows Both Cards
- Go back to Past Results
- Should see **2 history cards**
- Latest upload should be first (Inventory Data)
- Second upload below it (Test Sales Data)

**Expected order:** Newest first ✓

---

## 🔍 PHASE 5: PERMISSION TEST (ADMIN ONLY)

### Step 5.1: Create Upload as Different User (Optional)
If you have multiple test accounts:
- Log in as `User2`
- Create and publish a sheet
- Upload as User2

### Step 5.2: Verify Permission Filtering
- Log in as `User1` → Past Results shows only their uploads
- Log in as `SUPERUSER` → Past Results shows ALL uploads
- Log in as `User2` → Past Results shows only their uploads

---

## ❌ TROUBLESHOOTING

### Issue: "No upload history found yet" message still showing

**Check 1: Backend logs**
```bash
# Check if "/ingestion/uploads-list/" is being called
# Terminal should show: [timestamp] "GET /api/ingestion/uploads-list/ HTTP/1.1" 200
# Count the number of [{ in response - should not be empty []
```

**Check 2: Database**
```bash
python manage.py shell
>>> from ingestion.models import DataCleanerRun
>>> DataCleanerRun.objects.count()
# If 0, upload didn't save to DB
```

**Check 3: Browser Console**
```javascript
// Run in browser console
console.log("Check if any logs say: 'Normalized uploads: 0 items'")
// If so, API returned empty array
```

**Fix**: Re-create sheet and publish carefully. Watch all logs.

---

### Issue: Upload Button Does Nothing

**Solution:**
1. Open browser Console (F12)
2. Check for error messages like:
   - `401 Unauthorized` → Need to log in
   - `400 Bad Request` → Check sheet has data
   - `413 Payload Too Large` → Sheet exceeds 50MB
3. Publish again with valid data

---

### Issue: History Card Shows But With Missing Data

**Cause:** Analysis hasn't completed yet

**Solution:**
1. Wait 10-15 seconds
2. Refresh browser (F5)
3. Analysis should complete and data populate
4. Check backend for processing logs

---

## 📋 SUCCESS CHECKLIST

- [x] Backend logs show "✅ Upload complete"
- [x] Database has DataCleanerRun records
- [x] Browser console shows fetch logs
- [x] Past Results page renders history cards
- [x] Cards show correct status (PENDING, COMPLETED, etc)
- [x] Cards sorted by newest first
- [x] Multiple uploads all appear
- [x] Permission filtering works
- [x] Clicking card doesn't cause errors
- [x] No 404 or 500 errors in Network tab

---

## 🎯 EXPECTED BEHAVIOR

**When Database is EMPTY:**
```
GET /api/ingestion/uploads-list/
Response: []
UI: "No upload history found yet" message
```

**When Database Has 1 Record:**
```
GET /api/ingestion/uploads-list/
Response: [{id: 1, file_name: "sheet.json", ...}]
UI: Shows 1 history card with sheet data
```

**When Database Has Multiple Records:**
```
GET /api/ingestion/uploads-list/
Response: [{id: 3, ...}, {id: 2, ...}, {id: 1, ...}]  // Latest first
UI: Shows 3 cards in reverse chronological order
```

---

## 📞 LOGGING FOR SUPPORT

When reporting issues, provide:

1. **Browser Console Output** (F12 → Console):
   ```javascript
   // Copy all logs starting with 🔄 📡 ✅ ❌
   ```

2. **Network Response** (F12 → Network):
   ```
   GET /api/ingestion/uploads-list/
   Response body: [paste response]
   Status: [200, 404, 500, etc]
   ```

3. **Backend Log**:
   ```
   [timestamp] "POST /api/ingestion/upload/ HTTP/1.1" 200
   [paste any 🚀 💾 ✅ messages]
   ```

4. **Database State**:
   ```bash
   python manage.py shell
   >>> from ingestion.models import DataCleanerRun
   >>> DataCleanerRun.objects.count()
   [paste number]
   ```

---

## ✨ PRODUCTION DEPLOYMENT

Once tests pass in development:

1. Remove debug endpoints from `backend/ingestion/urls.py`:
   ```python
   # Remove these lines:
   path('debug-uploads/', views.DebugUploadsView.as_view(), name='debug-uploads'),
   path('simple-count/', views.SimpleCountView.as_view(), name='simple-count'),
   ```

2. Console logging will remain (helps with support)

3. Deploy to production

4. Run tests again on production environment

---

## 📚 CODE REFERENCE

**Key Files:**
- Frontend: `/frontend/src/pages/PredictiveAudit.jsx`
  - `fetchAuditData()` - Main history fetching function
  - `normalizeHistoryRows()` - Data normalization
  - History rendering section

- Backend: `/backend/ingestion/views.py`
  - `UploadListView` - GET /ingestion/uploads-list/
  - `FileUploadView` - POST /ingestion/upload/
  - `_uploads_for_user_or_legacy()` - Permission helper

- API Endpoints:
  - `POST /api/ingestion/upload/` - Upload new sheet
  - `GET /api/ingestion/uploads-list/` - Get upload history
  - `GET /api/ingestion/data-cleaner-runs/` - Fallback endpoint

