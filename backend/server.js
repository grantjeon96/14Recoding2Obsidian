import express from 'express';
import cors from 'cors';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs/promises';
import { existsSync } from 'fs';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 5000;

// 미들웨어 설정
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

const UPLOADS_DIR = path.join(__dirname, 'uploads');
const CONFIG_FILE = path.join(__dirname, 'config.json');

// 서버 시작 시 필요한 디렉토리 생성
async function initialize() {
  try {
    await fs.mkdir(UPLOADS_DIR, { recursive: true });
    
    // 기본 설정 파일 생성 (없을 경우)
    if (!existsSync(CONFIG_FILE)) {
      const defaultConfig = {
        geminiApiKey: '',
        obsidianPath: '',
        defaultTemplate: `# {{TITLE}}
- 일시: {{DATE}}
- 참석자: 

## 📌 주요 안건
- 여기에 회의의 핵심 주제를 적어주세요.

## 📝 회의 내용 요약
{{SUMMARY}}

## 🎯 향후 액션 아이템
{{ACTION_ITEMS}}

## 💬 상세 회의록 (STT 원본)
<details>
<summary>전체 대화 텍스트 보기</summary>

{{TRANSCRIPT}}
</details>
`
      };
      await fs.writeFile(CONFIG_FILE, JSON.stringify(defaultConfig, null, 2), 'utf-8');
    }
  } catch (err) {
    console.error('초기화 중 에러 발생:', err);
  }
}
initialize();

// Multer 설정 - 업로드 파일 임시 저장
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    cb(null, uniqueSuffix + '-' + file.originalname);
  }
});
const upload = multer({ storage });

// Helper: Config 파일 읽기
async function readConfig() {
  try {
    if (existsSync(CONFIG_FILE)) {
      const data = await fs.readFile(CONFIG_FILE, 'utf-8');
      return JSON.parse(data);
    }
  } catch (e) {
    console.error('설정 로드 실패:', e);
  }
  return {};
}

// Helper: Config 파일 저장
async function writeConfig(config) {
  await fs.writeFile(CONFIG_FILE, JSON.stringify(config, null, 2), 'utf-8');
}

// ----------------------------------------------------
// API 엔드포인트
// ----------------------------------------------------

// 1. 설정 정보 조회
app.get('/api/settings', async (req, res) => {
  const config = await readConfig();
  res.json({
    geminiApiKey: config.geminiApiKey || '',
    obsidianPath: config.obsidianPath || '',
    defaultTemplate: config.defaultTemplate || ''
  });
});

// 2. 설정 정보 저장
app.post('/api/settings', async (req, res) => {
  const { geminiApiKey, obsidianPath, defaultTemplate } = req.body;
  try {
    const currentConfig = await readConfig();
    const newConfig = {
      ...currentConfig,
      geminiApiKey: geminiApiKey !== undefined ? geminiApiKey : currentConfig.geminiApiKey,
      obsidianPath: obsidianPath !== undefined ? obsidianPath : currentConfig.obsidianPath,
      defaultTemplate: defaultTemplate !== undefined ? defaultTemplate : currentConfig.defaultTemplate
    };
    await writeConfig(newConfig);
    res.json({ success: true, message: '설정이 성공적으로 저장되었습니다.' });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 3. 오디오 파일 업로드
app.post('/api/upload', upload.single('audio'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ success: false, error: '업로드된 파일이 없습니다.' });
  }
  res.json({
    success: true,
    fileName: req.file.filename,
    originalName: req.file.originalname,
    path: req.file.path
  });
});

// 4. Gemini API를 이용한 음성 STT 및 요약본 작성
app.post('/api/summarize', async (req, res) => {
  const { fileName, summaryStyle } = req.body;
  
  if (!fileName) {
    return res.status(400).json({ success: false, error: '파일명이 제공되지 않았습니다.' });
  }

  const filePath = path.join(UPLOADS_DIR, fileName);
  if (!existsSync(filePath)) {
    return res.status(404).json({ success: false, error: '오디오 파일을 찾을 수 없습니다.' });
  }

  try {
    const config = await readConfig();
    const apiKey = config.geminiApiKey;

    if (!apiKey) {
      return res.status(400).json({ success: false, error: 'Gemini API Key가 설정되지 않았습니다. 설정 화면에서 입력해 주세요.' });
    }

    // Google GenAI SDK 초기화 (최신 SDK 사용법 준수)
    const ai = new GoogleGenAI({ apiKey });
    
    // 오디오 파일 읽기
    const fileBuffer = await fs.readFile(filePath);
    
    // 파일 확장자로 MIME 타입 추론
    const ext = path.extname(fileName).toLowerCase();
    let mimeType = 'audio/webm'; // 기본값
    if (ext === '.wav') mimeType = 'audio/wav';
    else if (ext === '.mp3') mimeType = 'audio/mp3';
    else if (ext === '.m4a') mimeType = 'audio/m4a';
    else if (ext === '.ogg') mimeType = 'audio/ogg';

    console.log(`Gemini API 분석 시작 (MIME: ${mimeType}, Size: ${(fileBuffer.length / 1024 / 1024).toFixed(2)} MB)`);

    // 오디오를 Gemini에 전달할 인라인 데이터 구성
    const audioPart = {
      inlineData: {
        data: fileBuffer.toString('base64'),
        mimeType: mimeType
      }
    };

    // 프롬프트 작성
    const systemInstruction = `
너는 유능한 비즈니스 회의 요약 비서이자 전문 속기사야.
제공된 오디오 음성을 듣고 다음 작업을 수행해줘:
1. **전체 대화록(Transcript)**: 오디오의 음성을 텍스트로 변환하여 그대로 받아 적어줘. 화자가 구분된다면 구분해서 대화형식으로 적어줘. 만약 화자 구분이 명확하지 않으면 시간대나 흐름에 따라 작성해줘.
2. **요약(Summary)**: 회의의 주요 안건, 논의된 중요 내용, 핵심 결정 사항을 일목요연하게 요약해줘.
3. **향후 액션 아이템(Action Items)**: 회의를 통해 각자 수행해야 하는 작업, 담당자, 마감 기한이 있다면 추출해서 보기 쉽게 리스트 형태로 작성해줘.

최종 답변은 반드시 JSON 형식으로만 출력해줘. JSON 외의 다른 텍스트(예: \`\`\`json 등)는 쓰지 말고 순수 JSON 객체만 반환해야 해.
반환할 JSON 구조는 다음과 같아야 해:
{
  "transcript": "음성 인식된 전체 텍스트 내용",
  "summary": "회의 내용 요약 (마크다운 형식 지원)",
  "actionItems": "향후 할 일 목록 (마크다운 형식 지원)"
}
답변 언어는 반드시 한국어(Korean)로 작성해줘.
`;

    // Gemini 1.5 Flash 모델 호출 (오디오 멀티모달 분석에 가장 최적이며 빠름)
    const response = await ai.models.generateContent({
      model: 'gemini-1.5-flash',
      contents: [
        {
          role: 'user',
          parts: [
            audioPart,
            { text: '위 오디오를 듣고 요청한 세 가지 사항(대화록, 요약, 액션 아이템)을 JSON 형식으로 한국어로 작성해줘.' }
          ]
        }
      ],
      config: {
        systemInstruction: systemInstruction,
        responseMimeType: 'application/json' // JSON 출력을 강제함
      }
    });

    const responseText = response.text;
    console.log('Gemini API 응답 수신 완료');
    
    // JSON 파싱
    const resultData = JSON.parse(responseText);

    // 템플릿 적용
    const dateStr = new Date().toLocaleDateString('ko-KR', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      weekday: 'long'
    });
    
    res.json({
      success: true,
      transcript: resultData.transcript,
      summary: resultData.summary,
      actionItems: resultData.actionItems,
      date: dateStr
    });

    // 분석 완료 후 임시 업로드 파일 삭제 (디스크 공간 절약)
    try {
      await fs.unlink(filePath);
    } catch (e) {
      console.warn('임시 파일 삭제 실패:', e);
    }

  } catch (err) {
    console.error('Gemini 분석 중 에러 발생:', err);
    res.status(500).json({ success: false, error: 'AI 분석 및 요약 중 에러가 발생했습니다: ' + err.message });
  }
});

// 5. Obsidian 볼트에 마크다운 파일 저장
app.post('/api/save', async (req, res) => {
  const { title, content, folderName } = req.body;

  if (!title || !content) {
    return res.status(400).json({ success: false, error: '제목과 내용이 필요합니다.' });
  }

  try {
    const config = await readConfig();
    const vaultPath = config.obsidianPath;

    if (!vaultPath) {
      return res.status(400).json({ success: false, error: '옵시디언 볼트 경로가 설정되지 않았습니다. 설정 화면에서 입력해 주세요.' });
    }

    // 볼트 절대경로 검증
    if (!existsSync(vaultPath)) {
      return res.status(400).json({ success: false, error: '설정된 옵시디언 볼트 경로가 존재하지 않습니다. 올바른 경로를 입력해 주세요.' });
    }

    // 파일명 포맷: YYYY-MM-DD_제목.md (파일명으로 쓸 수 없는 문자 제거)
    const safeTitle = title.replace(/[\/\\:*?"<>|]/g, '_');
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    const filename = `${yyyy}-${mm}-${dd}_${safeTitle}.md`;

    // 대상 디렉토리 설정 (볼트 경로 + 사용자가 정한 하위 폴더)
    let targetDir = vaultPath;
    if (folderName) {
      targetDir = path.join(vaultPath, folderName);
    }

    // 디렉토리 생성
    await fs.mkdir(targetDir, { recursive: true });

    // 최종 파일 저장 경로
    const finalFilePath = path.join(targetDir, filename);

    // 마크다운 파일 쓰기
    await fs.writeFile(finalFilePath, content, 'utf-8');
    
    console.log(`옵시디언 저장 완료: ${finalFilePath}`);
    res.json({
      success: true,
      filePath: finalFilePath,
      fileName: filename,
      message: '옵시디언 볼트에 파일이 성공적으로 추가되었습니다!'
    });
  } catch (err) {
    console.error('옵시디언 저장 에러:', err);
    res.status(500).json({ success: false, error: '옵시디언 저장 중 에러가 발생했습니다: ' + err.message });
  }
});

// 프론트엔드 빌드 정적 파일 서빙
const FRONTEND_DIST = path.join(__dirname, '../frontend/dist');
if (existsSync(FRONTEND_DIST)) {
  app.use(express.static(FRONTEND_DIST));
  app.get('*', (req, res) => {
    if (!req.path.startsWith('/api')) {
      res.sendFile(path.join(FRONTEND_DIST, 'index.html'));
    }
  });
}

// 외부 접속 허용 (0.0.0.0으로 바인딩하여 로컬 와이파이 망의 모바일 접속 차단 해제)
app.listen(PORT, '0.0.0.0', () => {
  console.log(`서버가 성공적으로 구동되었습니다.`);
  console.log(`- Local 주소: http://localhost:${PORT}`);
});
