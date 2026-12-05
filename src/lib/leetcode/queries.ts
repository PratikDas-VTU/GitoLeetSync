export const QUERY_USER_STATUS = `
query globalData {
  userStatus {
    isSignedIn
    username
    userSlug
    avatar
  }
}
`;

export const QUERY_USER_PROGRESS = `
query userProfileUserQuestionProgressV2($userSlug: String!) {
  userProfileUserQuestionProgressV2(userSlug: $userSlug) {
    numAcceptedQuestions {
      count
      difficulty
    }
  }
}
`;

export const QUERY_SOLVED_PROBLEMS = `
query problemsetQuestionList($categorySlug: String, $limit: Int, $skip: Int, $filters: QuestionListFilterInput) {
  problemsetQuestionList: questionList(
    categorySlug: $categorySlug
    limit: $limit
    skip: $skip
    filters: $filters
  ) {
    total: totalNum
    questions: data {
      frontendQuestionId: questionFrontendId
      title
      titleSlug
      difficulty
      status
      paidOnly: isPaidOnly
    }
  }
}
`;

export const QUERY_SUBMISSION_LIST = `
query submissionList($offset: Int!, $limit: Int!, $lastKey: String, $questionSlug: String) {
  submissionList(offset: $offset, limit: $limit, lastKey: $lastKey, questionSlug: $questionSlug) {
    lastKey
    hasNext
    submissions {
      id
      title
      titleSlug
      statusDisplay
      lang
      langName
      runtime
      timestamp
      url
      isPending
      memory
    }
  }
}
`;

export const QUERY_SUBMISSION_DETAILS = `
query submissionDetails($submissionId: Int!) {
  submissionDetails(submissionId: $submissionId) {
    code
    timestamp
    statusCode
    runtimeDisplay
    runtimePercentile
    memoryDisplay
    memoryPercentile
    totalCorrect
    totalTestcases
    lang {
      name
      verboseName
    }
    question {
      questionId
      questionFrontendId
      title
      titleSlug
      difficulty
    }
    notes
  }
}
`;

export const QUERY_QUESTION_DATA = `
query questionData($titleSlug: String!) {
  question(titleSlug: $titleSlug) {
    questionId
    questionFrontendId
    title
    titleSlug
    content
    difficulty
    isPaidOnly
    stats
    hints
    similarQuestions
    topicTags {
      name
      slug
    }
  }
}
`;
