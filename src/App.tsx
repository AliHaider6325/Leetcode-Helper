import React, { useState } from "react";

// The main App component for the Chrome extension popup.
// All logic and UI are contained within this single file to simplify the project structure.
// This is a common pattern for small, self-contained extensions.
const App: React.FC = () => {
  const [problemText, setProblemText] = useState<string>("");
  const [userCode, setUserCode] = useState<string>("");
  console.log(problemText);
  console.log(userCode);

  const [explanation, setExplanation] = useState<string>("");
  const [hints, setHints] = useState<string>("");
  const [solution, setSolution] = useState<string>("");
  const [correctedCode, setCorrectedCode] = useState<string>("");
  const [codeErrorExplanation, setCodeErrorExplanation] = useState<string>("");
  const [approach, setApproach] = useState<string>("");
  const [timeComplexity, setTimeComplexity] = useState<string>("");
  const [spaceComplexity, setSpaceComplexity] = useState<string>("");
  const [recommendations, setRecommendations] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [activePrompt, setActivePrompt] = useState<
    "explanation" | "hints" | "solution" | "checkCode" | "analysisOnly" | null
  >(null);
  const [error, setError] = useState<string>("");

  // A single, unified function to handle all API calls.
  // This reduces code duplication and centralizes the logic.
  const handleApiCall = async (
    promptType:
      | "explanation"
      | "hints"
      | "solution"
      | "checkCode"
      | "analysisOnly",
    promptConfig: {
      systemPrompt: string;
      responseMimeType?: string;
      responseSchema?: Record<string, any>;
    }
  ) => {
    // 1. Reset state and set loading indicators
    setLoading(true);
    setActivePrompt(promptType);
    setError("");
    setExplanation("");
    setHints("");
    setSolution("");
    setCorrectedCode("");
    setCodeErrorExplanation("");
    setApproach("");
    setTimeComplexity("");
    setSpaceComplexity("");
    setRecommendations("");

    try {
      // 2. Get the current active tab and inject a script to retrieve problem text and user code.
      const tabs: chrome.tabs.Tab[] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      const tab: chrome.tabs.Tab | undefined = tabs[0];
      const tabId: number | undefined = tab?.id;

      if (typeof tabId !== "number") {
        throw new Error(
          "Could not find an active tab or tab ID. Are you sure you are on a LeetCode problem page?"
        );
      }

      const injectionResult = await chrome.scripting.executeScript({
        target: { tabId: tabId },
        func: () => {
          const problemElement = document.querySelector(
            "meta[name=description]"
          );
          const problemText = problemElement?.getAttribute("content");
          const codeLines = document.querySelectorAll(".view-line");

          const code = Array.from(codeLines)
            .map((line) => line.textContent || "")
            .join("\n");

          return { problemText, code };
        },
      });

      const extractedData = injectionResult[0]?.result;
      const text = extractedData?.problemText;
      const code = extractedData?.code;

      if (!text) {
        throw new Error(
          "Could not find the problem text on this page. Are you sure you are on a LeetCode problem page?"
        );
      }

      if (
        (promptType === "checkCode" || promptType === "analysisOnly") &&
        !code
      ) {
        throw new Error(
          "Could not find your code. Make sure you have code written in the editor."
        );
      }

      setProblemText(text);
      if (code) {
        setUserCode(code);
      }

      // 3. Call the Gemini API with the appropriate payload.
      const apiKey = ""; // Canvas will provide this.
      const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-05-20:generateContent?key=${apiKey}`;

      let userQuery = `Explain this LeetCode problem:\n\n${text.substring(
        0,
        1000
      )}...`;

      const payload: Record<string, any> = {
        contents: [{ parts: [{ text: userQuery }] }],
        systemInstruction: { parts: [{ text: promptConfig.systemPrompt }] },
      };

      // Add code-specific user query and generation config if needed
      if (promptType === "checkCode" || promptType === "analysisOnly") {
        userQuery = `Analyze the code below for the following problem:\n\nProblem:\n${text}\n\nCode:\n${code}`;
        payload.contents[0].parts[0].text = userQuery;
        payload.generationConfig = {
          responseMimeType: promptConfig.responseMimeType,
          responseSchema: promptConfig.responseSchema,
        };
      }

      const response = await fetch(apiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(`API error: ${JSON.stringify(errorData)}`);
      }

      const result = await response.json();
      let generatedText: string | undefined =
        result?.candidates?.[0]?.content?.parts?.[0]?.text;

      if (!generatedText) {
        throw new Error("Failed to get a response from the AI.");
      }

      // 4. Handle the different response types
      switch (promptType) {
        case "explanation":
          setExplanation(generatedText);
          break;
        case "hints":
          setHints(generatedText);
          break;
        case "solution":
          setSolution(generatedText);
          break;
        case "checkCode":
        case "analysisOnly":
          try {
            console.log("Raw AI response:", generatedText);

            // Attempt to parse the JSON
            let parsedData;
            try {
              parsedData = JSON.parse(generatedText);
            } catch (parseError) {
              // Fallback for cases where the model might wrap JSON in markdown.
              const jsonMatch = generatedText.match(/```json\n([\s\S]*?)\n```/);
              if (jsonMatch) {
                parsedData = JSON.parse(jsonMatch[1].trim());
              } else {
                console.error(
                  "Failed to parse JSON. Raw response:",
                  generatedText
                );
                throw new Error(
                  "The AI's response was not in the expected JSON format. Please try again."
                );
              }
            }

            // DEBUGGING: Log the expected keys to confirm what the code is looking for.
            const expectedKeys =
              promptType === "checkCode"
                ? [
                    "explanation",
                    "correctedCode",
                    "approach",
                    "timeComplexity",
                    "spaceComplexity",
                  ]
                : [
                    "approach",
                    "timeComplexity",
                    "spaceComplexity",
                    "recommendations",
                  ];

            console.log("Expected keys:", expectedKeys);

            // Validate the parsed JSON has the expected keys
            const hasRequiredKeys = expectedKeys.every(
              (key) => key in parsedData
            );

            if (!hasRequiredKeys) {
              const missingKeys = expectedKeys.filter(
                (key) => !(key in parsedData)
              );
              throw new Error(
                `Response missing required keys: ${missingKeys.join(", ")}`
              );
            }

            // Set state based on prompt type
            setApproach(parsedData.approach || "");
            setTimeComplexity(parsedData.timeComplexity || "");
            setSpaceComplexity(parsedData.spaceComplexity || "");
            if (promptType === "checkCode") {
              setCorrectedCode(parsedData.correctedCode || "");
              setCodeErrorExplanation(parsedData.explanation || "");
            }
            if (promptType === "analysisOnly") {
              setRecommendations(parsedData.recommendations || "");
            }
          } catch (e: any) {
            console.error("Failed to process AI response:", e);
            console.log("Raw AI response:", generatedText);
            setError(`An error occurred: ${e.message}`);
          }
          break;
        default:
          break;
      }
    } catch (err: any) {
      console.error(err);
      setError(`An error occurred: ${err.message}`);
    } finally {
      setLoading(false);
      setActivePrompt(null);
    }
  };

  const getProblemPrompt = () =>
    "You are a helpful programming tutor. Explain the following LeetCode problem in a simple, easy-to-understand way. Focus on the core logic and constraints. Use simple words and analogies.";
  const getHintsPrompt = () =>
    "You are a helpful programming tutor. Provide a hint for the following LeetCode problem. Do not give the solution. Focus on a step-by-step approach or a key data structure. The hint should not give away the answer directly.";
  const getSolutionPrompt = () =>
    "You are a helpful programming tutor. Provide the complete code solution for the following LeetCode problem. Use markdown code blocks to format the solution and provide brief comments on the key steps.";

  const checkCodePrompt = {
    systemPrompt:
      "Analyze the provided code for the given LeetCode problem. Return a single, valid JSON object containing the keys 'explanation', 'correctedCode', 'approach', 'timeComplexity', and 'spaceComplexity'. Ensure the JSON is properly formatted, with no markdown, code blocks, or extra text before or after the JSON. Escape any special characters (e.g., backticks, quotes, newlines) in the 'correctedCode' and 'explanation' fields to ensure valid JSON. Do not include any additional text or explanations outside the JSON object.",
    responseMimeType: "application/json",
    responseSchema: {
      type: "OBJECT",
      properties: {
        explanation: { type: "STRING" },
        correctedCode: { type: "STRING" },
        approach: { type: "STRING" },
        timeComplexity: { type: "STRING" },
        spaceComplexity: { type: "STRING" },
      },
    },
  };

  const analysisOnlyPrompt = {
    systemPrompt:
      "Analyze the provided code for the given LeetCode problem. Return a single, valid JSON object containing the keys 'approach', 'timeComplexity', 'spaceComplexity', and 'recommendations'. Ensure the JSON is properly formatted, with no markdown, code blocks, or extra text before or after the JSON. Escape any special characters (e.g., backticks, quotes, newlines) in the 'recommendations' and 'approach' fields to ensure valid JSON. Do not include any additional text or explanations outside the JSON object.",
    responseMimeType: "application/json",
    responseSchema: {
      type: "OBJECT",
      properties: {
        approach: { type: "STRING" },
        timeComplexity: { type: "STRING" },
        spaceComplexity: { type: "STRING" },
        recommendations: { type: "STRING" },
      },
    },
  };

  return (
    <div className="flex flex-col items-center justify-center p-6 bg-gray-900 text-white min-w-[300px] font-sans">
      <h1 className="text-xl font-bold mb-4 text-center">LeetCode Explainer</h1>
      <div className="flex w-full space-x-2">
        <button
          onClick={() =>
            handleApiCall("explanation", { systemPrompt: getProblemPrompt() })
          }
          className="flex-1 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white font-semibold rounded-lg shadow-md transition-all duration-200 ease-in-out transform hover:scale-105"
          disabled={loading}
        >
          {loading && activePrompt === "explanation" ? (
            <div className="flex items-center justify-center">
              <svg
                className="animate-spin -ml-1 mr-3 h-5 w-5 text-white"
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                ></circle>
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                ></path>
              </svg>
              Explaining...
            </div>
          ) : (
            "Explain Problem"
          )}
        </button>
        <button
          onClick={() =>
            handleApiCall("hints", { systemPrompt: getHintsPrompt() })
          }
          className="flex-1 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white font-semibold rounded-lg shadow-md transition-all duration-200 ease-in-out transform hover:scale-105"
          disabled={loading}
        >
          {loading && activePrompt === "hints" ? (
            <div className="flex items-center justify-center">
              <svg
                className="animate-spin -ml-1 mr-3 h-5 w-5 text-white"
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                ></circle>
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                ></path>
              </svg>
              Getting Hints...
            </div>
          ) : (
            "Get Hints"
          )}
        </button>
        <button
          onClick={() =>
            handleApiCall("solution", { systemPrompt: getSolutionPrompt() })
          }
          className="flex-1 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white font-semibold rounded-lg shadow-md transition-all duration-200 ease-in-out transform hover:scale-105"
          disabled={loading}
        >
          {loading && activePrompt === "solution" ? (
            <div className="flex items-center justify-center">
              <svg
                className="animate-spin -ml-1 mr-3 h-5 w-5 text-white"
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                ></circle>
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                ></path>
              </svg>
              Getting Solution...
            </div>
          ) : (
            "Get Solution"
          )}
        </button>
      </div>

      <div className="w-full mt-6 flex space-x-2">
        <button
          onClick={() => handleApiCall("checkCode", checkCodePrompt)}
          className="flex-1 px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white font-semibold rounded-lg shadow-md transition-all duration-200 ease-in-out transform hover:scale-105"
          disabled={loading}
        >
          {loading && activePrompt === "checkCode" ? (
            <div className="flex items-center justify-center">
              <svg
                className="animate-spin -ml-1 mr-3 h-5 w-5 text-white"
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                ></circle>
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                ></path>
              </svg>
              Checking Code...
            </div>
          ) : (
            "Check My Code"
          )}
        </button>
        <button
          onClick={() => handleApiCall("analysisOnly", analysisOnlyPrompt)}
          className="flex-1 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg shadow-md transition-all duration-200 ease-in-out transform hover:scale-105"
          disabled={loading}
        >
          {loading && activePrompt === "analysisOnly" ? (
            <div className="flex items-center justify-center">
              <svg
                className="animate-spin -ml-1 mr-3 h-5 w-5 text-white"
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                ></circle>
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                ></path>
              </svg>
              Analyzing...
            </div>
          ) : (
            "Get Analysis"
          )}
        </button>
      </div>

      {error && (
        <div className="mt-4 p-3 bg-red-800 text-red-100 rounded-lg text-sm text-center">
          {error}
        </div>
      )}

      {explanation && !loading && (
        <div className="mt-6 w-full p-4 bg-gray-800 rounded-lg shadow-inner">
          <h2 className="text-lg font-semibold mb-2">Explanation</h2>
          <div className="prose prose-sm prose-invert max-w-none text-gray-200">
            <p className="whitespace-pre-wrap">{explanation}</p>
          </div>
        </div>
      )}

      {hints && !loading && (
        <div className="mt-6 w-full p-4 bg-gray-800 rounded-lg shadow-inner">
          <h2 className="text-lg font-semibold mb-2">Hints</h2>
          <div className="prose prose-sm prose-invert max-w-none text-gray-200">
            <p className="whitespace-pre-wrap">{hints}</p>
          </div>
        </div>
      )}

      {solution && !loading && (
        <div className="mt-6 w-full p-4 bg-gray-800 rounded-lg shadow-inner">
          <h2 className="text-lg font-semibold mb-2">Solution</h2>
          <div className="prose prose-sm prose-invert max-w-none text-gray-200">
            <p className="whitespace-pre-wrap">{solution}</p>
          </div>
        </div>
      )}

      {(correctedCode ||
        codeErrorExplanation ||
        recommendations ||
        approach ||
        timeComplexity ||
        spaceComplexity) &&
        !loading && (
          <div className="mt-6 w-full p-4 bg-gray-800 rounded-lg shadow-inner">
            <h2 className="text-lg font-semibold mb-2">Code Check Results</h2>
            {approach && (
              <div className="text-sm mb-2">
                <span className="font-semibold text-purple-400">
                  Approach:{" "}
                </span>
                <span className="text-gray-300">{approach}</span>
              </div>
            )}
            {timeComplexity && (
              <div className="text-sm mb-2">
                <span className="font-semibold text-purple-400">
                  Time Complexity:{" "}
                </span>
                <span className="text-gray-300">{timeComplexity}</span>
              </div>
            )}
            {spaceComplexity && (
              <div className="text-sm mb-4">
                <span className="font-semibold text-purple-400">
                  Space Complexity:{" "}
                </span>
                <span className="text-gray-300">{spaceComplexity}</span>
              </div>
            )}
            {codeErrorExplanation && (
              <div className="text-sm mb-4">
                <p className="whitespace-pre-wrap text-yellow-300">
                  {codeErrorExplanation}
                </p>
              </div>
            )}
            {recommendations && (
              <div className="text-sm mb-4">
                <h3 className="text-md font-semibold mb-1">Recommendations</h3>
                <p className="whitespace-pre-wrap text-gray-300">
                  {recommendations}
                </p>
              </div>
            )}
            {correctedCode && (
              <div>
                <h3 className="text-md font-semibold mb-1">Corrected Code</h3>
                <pre className="p-3 bg-gray-900 rounded-md overflow-x-auto text-sm text-gray-500">
                  <code className="whitespace-pre-wrap">{correctedCode}</code>
                </pre>
              </div>
            )}
          </div>
        )}
    </div>
  );
};

export default App;
