import { FaceDetector } from './src/faceDetector.js?v=18';
import { Measurement } from './src/measurement.js?v=18';

document.addEventListener('DOMContentLoaded', async () => {
    const dropzone = document.getElementById('dropzone');
    const fileInput = document.getElementById('fileInput');
    const workspace = document.getElementById('workspace');
    const sourceImage = document.getElementById('sourceImage');
    const overlayCanvas = document.getElementById('overlayCanvas');
    const loadingOverlay = document.getElementById('loadingOverlay');
    const faceLengthResult = document.getElementById('faceLengthResult');
    const pixelScaleResult = document.getElementById('pixelScaleResult');
    const resetBtn = document.getElementById('resetBtn');

    const faceDetector = new FaceDetector();
    const measurement = new Measurement();

    // Initialize Face Detector in background
    faceDetector.initialize().catch(err => {
        alert("AI 模型載入失敗，請確認網路連線或重新整理頁面。");
        console.error(err);
    });

    // --- Event Listeners ---
    
    // Drag and Drop
    dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropzone.classList.add('dragover');
    });

    dropzone.addEventListener('dragleave', () => {
        dropzone.classList.remove('dragover');
    });

    dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.classList.remove('dragover');
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            handleFile(e.dataTransfer.files[0]);
        }
    });

    // Click to upload
    dropzone.addEventListener('click', () => {
        fileInput.click();
    });

    fileInput.addEventListener('change', (e) => {
        if (e.target.files && e.target.files.length > 0) {
            handleFile(e.target.files[0]);
        }
    });

    // Reset
    resetBtn.addEventListener('click', () => {
        workspace.classList.add('hidden');
        dropzone.classList.remove('hidden');
        fileInput.value = '';
        
        // Clear canvas
        const ctx = overlayCanvas.getContext('2d');
        ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
    });

    // --- Tabs Logic ---
    const tabBtns = document.querySelectorAll('.tab-btn');
    const tabContents = document.querySelectorAll('.tab-content');

    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            tabBtns.forEach(b => {
                b.classList.remove('active');
                b.style.background = 'rgba(255,255,255,0.1)';
            });
            tabContents.forEach(c => c.style.display = 'none');

            btn.classList.add('active');
            btn.style.background = 'var(--accent)';
            const targetId = btn.getAttribute('data-tab');
            document.getElementById(targetId).style.display = 'block';
            
            // Recalculate canvas position in case of any layout shifts
            if (typeof adjustCanvasSize === 'function') {
                setTimeout(adjustCanvasSize, 10);
            }
        });
    });

    // --- Logic ---

    // State for interactive measurement
    let currentPixelsPerMm = 0;
    let currentPoints = null; // Object containing lengthP1, lengthP2, widthP1, widthP2
    let currentLandmarks = null; // Store raw landmarks for shape calculation
    let currentImgWidth = 0;
    let currentImgHeight = 0;
    let draggingPointName = null; // 'lengthP1', 'lengthP2', 'widthP1', 'widthP2'

    function handleFile(file) {
        if (!file.type.startsWith('image/')) {
            alert('請上傳圖片檔案 (JPG, PNG)');
            return;
        }

        const reader = new FileReader();
        reader.onload = (e) => {
            sourceImage.src = e.target.result;
            
            // Show workspace, hide dropzone
            dropzone.classList.add('hidden');
            workspace.classList.remove('hidden');
            
            // Wait for image to load to get dimensions
            sourceImage.onload = () => {
                processImage();
            };
        };
        reader.readAsDataURL(file);
    }

    async function processImage() {
        loadingOverlay.classList.add('active');

        try {
            // Force a reflow so clientWidth/clientHeight are accurate
            sourceImage.style.display = 'block';

            // Create a temporary canvas to draw the image. 
            // This is CRITICAL because HTMLImageElement might have EXIF rotation applied by the browser's CSS,
            // but MediaPipe might read the raw, unrotated pixel buffer. 
            // Drawing it to a canvas forces the pixels to match the visual (rotated) representation.
            const tempCanvas = document.createElement('canvas');
            const tempCtx = tempCanvas.getContext('2d');
            
            // We use the natural dimensions, but if EXIF rotation is applied visually, we should rely on the visual aspect ratio.
            // Using clientWidth/clientHeight ensures we match exactly what the user sees.
            const visualWidth = sourceImage.clientWidth;
            const visualHeight = sourceImage.clientHeight;
            
            tempCanvas.width = visualWidth;
            tempCanvas.height = visualHeight;
            tempCtx.drawImage(sourceImage, 0, 0, visualWidth, visualHeight);

            // Wait for model if not ready
            if (!faceDetector.isReady) {
                await faceDetector.initialize();
            }

            // Detect faces USING THE CANVAS, not the image element!
            const results = await faceDetector.detectFaces(tempCanvas);

            if (!results.faceLandmarks || results.faceLandmarks.length === 0) {
                alert('無法在照片中偵測到清晰的臉部或眼睛，請換一張光線明亮、正面的照片。');
                loadingOverlay.classList.remove('active');
                return;
            }

            currentImgWidth = visualWidth;
            currentImgHeight = visualHeight;

            overlayCanvas.width = currentImgWidth;
            overlayCanvas.height = currentImgHeight;
            adjustCanvasSize();

            currentLandmarks = results.faceLandmarks;

            // Calculate scale and initial points using visual dimensions
            currentPixelsPerMm = measurement.calculateScale(currentLandmarks, currentImgWidth, currentImgHeight);
            currentPoints = measurement.getDefaultPoints(currentLandmarks, currentImgWidth, currentImgHeight);
            
            updateMeasurement();

        } catch (error) {
            console.error("處理圖片時發生錯誤:", error);
            alert("處理圖片時發生錯誤：" + error.message);
        } finally {
            loadingOverlay.classList.remove('active');
        }
    }

    function updateMeasurement() {
        if (!currentPoints || !currentPixelsPerMm) return;

        const lengthCm = measurement.calculateLength(currentPoints.lengthP1, currentPoints.lengthP2, currentPixelsPerMm);
        const widthCm = measurement.calculateLength(currentPoints.widthP1, currentPoints.widthP2, currentPixelsPerMm);
        
        // Update UI Text
        faceLengthResult.textContent = `${lengthCm} cm`;
        document.getElementById('faceWidthResult').textContent = `${widthCm} cm`;
        pixelScaleResult.textContent = `${currentPixelsPerMm.toFixed(2)} px / mm`;

        // Face Shape and Recommendations
        if (currentLandmarks) {
            const shapeResult = measurement.classifyFaceShape(currentLandmarks, lengthCm, widthCm, currentImgWidth, currentImgHeight);
            if (shapeResult) {
                document.getElementById('faceShapeResult').textContent = shapeResult.shape;
                document.getElementById('faceShapeDesc').textContent = shapeResult.description;
                document.getElementById('faceShapeDebug').textContent = shapeResult.debugInfo;
                
                const recContainer = document.getElementById('hairstyleRecommendations');
                const suitableList = document.getElementById('suitableHairstyles');
                const avoidList = document.getElementById('avoidHairstyles');
                const avoidTitle = document.getElementById('avoidHairstylesTitle');
                
                if (shapeResult.recommendation) {
                    recContainer.style.display = 'block';
                    
                    const renderRecommendations = () => {
                        const gender = document.querySelector('input[name="genderToggle"]:checked').value;
                        const recs = shapeResult.recommendation[gender];
                        
                        if (recs) {
                            // Render suitable hairstyles
                            suitableList.innerHTML = recs.suitable.map(item => `<li>${item}</li>`).join('');
                            
                            // Render avoid hairstyles
                            if (recs.avoid && recs.avoid.length > 0) {
                                avoidTitle.style.display = 'block';
                                avoidList.style.display = 'block';
                                avoidList.innerHTML = recs.avoid.map(item => `<li>${item}</li>`).join('');
                            } else {
                                avoidTitle.style.display = 'none';
                                avoidList.style.display = 'none';
                            }
                        }
                    };
                    
                    // Render initially
                    renderRecommendations();
                    
                    // Add listeners to radio buttons to re-render when gender changes
                    document.querySelectorAll('input[name="genderToggle"]').forEach(radio => {
                        // Remove old listeners to avoid memory leaks if updateMeasurement is called multiple times
                        radio.replaceWith(radio.cloneNode(true));
                    });
                    document.querySelectorAll('input[name="genderToggle"]').forEach(radio => {
                        radio.addEventListener('change', renderRecommendations);
                    });

                } else {
                    recContainer.style.display = 'none';
                }
            }
        }

        // Redraw
        measurement.drawResults(overlayCanvas, currentPoints, lengthCm, widthCm);
    }

    // --- Interaction Logic ---
    function getMousePos(canvas, evt) {
        const rect = canvas.getBoundingClientRect();
        // Calculate the scale factor between actual canvas resolution and visual CSS size
        const scaleX = canvas.width / rect.width;
        const scaleY = canvas.height / rect.height;

        return {
            x: (evt.clientX - rect.left) * scaleX,
            y: (evt.clientY - rect.top) * scaleY
        };
    }

    function isPointHovered(mousePt, targetPt) {
        // Hitbox radius = 30px in canvas coordinates
        const hitRadius = 30;
        const dx = mousePt.x - targetPt.x;
        const dy = mousePt.y - targetPt.y;
        return (dx * dx + dy * dy) <= hitRadius * hitRadius;
    }

    overlayCanvas.addEventListener('mousedown', (e) => {
        if (!currentPoints) return;
        const mousePt = getMousePos(overlayCanvas, e);

        // Check which point is clicked (prioritize length points if overlapping)
        if (isPointHovered(mousePt, currentPoints.lengthP1)) {
            draggingPointName = 'lengthP1';
        } else if (isPointHovered(mousePt, currentPoints.lengthP2)) {
            draggingPointName = 'lengthP2';
        } else if (isPointHovered(mousePt, currentPoints.widthP1)) {
            draggingPointName = 'widthP1';
        } else if (isPointHovered(mousePt, currentPoints.widthP2)) {
            draggingPointName = 'widthP2';
        }
    });

    overlayCanvas.addEventListener('mousemove', (e) => {
        if (!currentPoints) return;
        
        const mousePt = getMousePos(overlayCanvas, e);

        // Change cursor if hovering over any point
        let isHovering = false;
        for (const ptName in currentPoints) {
            if (isPointHovered(mousePt, currentPoints[ptName])) {
                isHovering = true;
                break;
            }
        }
        
        if (isHovering || draggingPointName) {
            overlayCanvas.style.cursor = draggingPointName ? 'grabbing' : 'grab';
        } else {
            overlayCanvas.style.cursor = 'default';
        }

        if (draggingPointName) {
            currentPoints[draggingPointName].x = mousePt.x;
            currentPoints[draggingPointName].y = mousePt.y;
            updateMeasurement();
        }
    });

    overlayCanvas.addEventListener('mouseup', () => {
        draggingPointName = null;
        overlayCanvas.style.cursor = 'default';
    });
    
    overlayCanvas.addEventListener('mouseleave', () => {
        draggingPointName = null;
        overlayCanvas.style.cursor = 'default';
    });

    function adjustCanvasSize() {
        // The canvas width/height properties are set to natural image size.
        // We use CSS to scale it exactly as the image and position it perfectly over it.
        overlayCanvas.style.width = `${sourceImage.clientWidth}px`;
        overlayCanvas.style.height = `${sourceImage.clientHeight}px`;
        overlayCanvas.style.top = `${sourceImage.offsetTop}px`;
        overlayCanvas.style.left = `${sourceImage.offsetLeft}px`;
    }

    // Adjust canvas when window resizes
    window.addEventListener('resize', () => {
        if (!workspace.classList.contains('hidden')) {
            adjustCanvasSize();
        }
    });
});
